<?php
declare(strict_types=1);

function api_transfer_ready(PDO $db): void {
    if (!api_table_exists($db, 'campus_transfers') || !api_table_exists($db, 'campus_transfer_archives')) {
        api_error('TRANSFERS_UNAVAILABLE', 'Campus transfers are not ready yet. Ask a TPK Super Admin to finish the database update.', 503);
    }
}

function api_transfer_create_record(PDO $db, array $actor, string $type, int $entityId, int $destinationId, string $notes = ''): int {
    api_transfer_ready($db);
    $type = strtoupper($type);
    if (!in_array($type, ['CHILD', 'TEACHER'], true) || $entityId < 1 || $destinationId < 1) api_error('VALIDATION_ERROR', 'Choose a child or teacher and a destination campus.', 422);
    if ($destinationId === (int)$actor['campus_id']) api_error('VALIDATION_ERROR', 'Choose a different destination campus.', 422);
    $campus = $db->prepare('SELECT id FROM campuses WHERE id=?');
    $campus->execute([$destinationId]);
    if (!$campus->fetchColumn()) api_error('CAMPUS_NOT_FOUND', 'Choose a campus from the campus list.', 422);
    if ($type === 'CHILD') {
        $person = $db->prepare('SELECT c.id FROM children c JOIN families f ON f.id=c.family_id WHERE c.id=? AND f.campus_id=? AND c.is_active=1');
        $person->execute([$entityId, (int)$actor['campus_id']]);
    } else {
        $person = $db->prepare("SELECT s.id FROM staff_users s WHERE s.id=? AND s.campus_id=? AND s.access_level='TPK_ADMIN' AND s.is_active=1 AND s.account_status='VERIFIED' AND s.team_status<>'INACTIVE'");
        $person->execute([$entityId, (int)$actor['campus_id']]);
        if (workspace_badges($db)[$entityId]['globalAdmin'] ?? false) api_error('TRANSFER_NOT_ALLOWED', 'A Global Admin must be reviewed separately before any campus change.', 409);
    }
    if (!$person->fetchColumn()) api_error('TRANSFER_PERSON_NOT_AVAILABLE', 'This active child or teacher is not in your campus.', 404);
    $existing = $db->prepare("SELECT id FROM campus_transfers WHERE entity_type=? AND source_entity_id=? AND status IN ('PENDING_SOURCE','PENDING_DESTINATION') LIMIT 1");
    $existing->execute([$type, $entityId]);
    if ($existing->fetchColumn()) api_error('TRANSFER_ALREADY_PENDING', 'This person already has a campus transfer awaiting approval.', 409);
    $notes = trim($notes);
    if (strlen($notes) > 2000) api_error('VALIDATION_ERROR', 'Transfer notes must be 2,000 characters or fewer.', 422);
    $insert = $db->prepare("INSERT INTO campus_transfers(entity_type,source_entity_id,source_campus_id,destination_campus_id,requested_by_staff_user_id,request_reason,request_notes) VALUES(?,?,?,?,?,'CAMPUS_TRANSFER',?)");
    $insert->execute([$type, $entityId, (int)$actor['campus_id'], $destinationId, (int)$actor['id'], $notes ?: null]);
    $id = (int)$db->lastInsertId();
    api_audit($db, $actor, 'CAMPUS_TRANSFER_REQUESTED', $type === 'CHILD' ? 'Child' : 'StaffUser', $entityId, ['transferId'=>$id,'destinationCampusId'=>$destinationId]);
    return $id;
}

function api_transfer_create(PDO $db): never {
    $actor = api_actor($db);
    $input = api_input();
    $id = api_transfer_create_record($db, $actor, (string)($input['entityType'] ?? ''), (int)($input['entityId'] ?? 0), (int)($input['destinationCampusId'] ?? 0), (string)($input['notes'] ?? ''));
    api_ok(['id'=>$id,'status'=>'PENDING_SOURCE'], 201);
}

function api_transfer_campuses(PDO $db): never {
    $actor=api_actor($db);
    $query=$db->query('SELECT id,name,code FROM campuses ORDER BY name,id');
    $all=$query->fetchAll();
    $items=array_values(array_filter($all,fn($row)=>(int)$row['id']!==(int)$actor['campus_id']));
    api_ok(['items'=>$items,'allItems'=>$actor['access_level']==='TPK_SUPER_ADMIN'?$all:[],'campusId'=>(int)$actor['campus_id']]);
}

function api_transfer_list(PDO $db): never {
    $actor = api_actor($db, true);
    api_transfer_ready($db);
    $sql = "SELECT t.id,t.entity_type AS entityType,t.source_entity_id AS sourceEntityId,t.destination_entity_id AS destinationEntityId,
      t.source_campus_id AS sourceCampusId,t.destination_campus_id AS destinationCampusId,t.request_reason AS reason,t.request_notes AS notes,t.status,
      t.created_at AS createdAt,t.source_decision_at AS sourceDecisionAt,t.destination_decision_at AS destinationDecisionAt,
      source.name AS sourceCampusName,dest.name AS destinationCampusName,requester.name AS requestedBy,
      CASE WHEN t.entity_type='CHILD' THEN TRIM(CONCAT(c.first_name,' ',c.last_name)) ELSE COALESCE(NULLIF(TRIM(CONCAT(p.first_name,' ',p.last_name)),''),staff.name) END AS personName
      FROM campus_transfers t JOIN campuses source ON source.id=t.source_campus_id JOIN campuses dest ON dest.id=t.destination_campus_id
      JOIN staff_users requester ON requester.id=t.requested_by_staff_user_id
      LEFT JOIN children c ON t.entity_type='CHILD' AND c.id=t.source_entity_id
      LEFT JOIN staff_users staff ON t.entity_type='TEACHER' AND staff.id=t.source_entity_id
      LEFT JOIN teacher_profiles p ON p.staff_user_id=staff.id
      WHERE t.source_campus_id=? OR t.destination_campus_id=? ORDER BY FIELD(t.status,'PENDING_SOURCE','PENDING_DESTINATION','COMPLETED','DECLINED_SOURCE','DECLINED_DESTINATION'),t.created_at DESC LIMIT 300";
    $query = $db->prepare($sql);
    $query->execute([(int)$actor['campus_id'], (int)$actor['campus_id']]);
    $rows = $query->fetchAll();
    foreach ($rows as &$row) {
        $row['canDecide'] = ($row['status'] === 'PENDING_SOURCE' && (int)$row['sourceCampusId'] === (int)$actor['campus_id']) || ($row['status'] === 'PENDING_DESTINATION' && (int)$row['destinationCampusId'] === (int)$actor['campus_id']);
        $row['isIncoming'] = (int)$row['destinationCampusId'] === (int)$actor['campus_id'];
    }
    unset($row);
    $campuses = $db->prepare('SELECT id,name,code FROM campuses WHERE id<>? ORDER BY name,id');
    $campuses->execute([(int)$actor['campus_id']]);
    api_ok(['items'=>$rows,'campuses'=>$campuses->fetchAll(),'campusId'=>(int)$actor['campus_id']]);
}

function api_transfer_insert(PDO $db, string $table, array $row, array $overrides = [], array $omit = ['id']): int {
    $columnsQuery = $db->prepare('SELECT column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND extra NOT LIKE "%GENERATED%"');
    $columnsQuery->execute([$table]);
    $allowed = array_fill_keys(array_map('strval', $columnsQuery->fetchAll(PDO::FETCH_COLUMN)), true);
    $values = [];
    foreach ($row as $key=>$value) {
        if (!isset($allowed[$key]) || in_array($key, $omit, true)) continue;
        $values[$key] = $value;
    }
    foreach ($overrides as $key=>$value) {
        if (!isset($allowed[$key]) || $key === 'id') continue;
        $values[$key] = $value;
    }
    if (!$values) throw new RuntimeException('The transfer could not copy the campus record.');
    $keys = array_keys($values);
    $sql = 'INSERT INTO '.$table.' ('.implode(',', array_map(fn($key)=>'`'.$key.'`', $keys)).') VALUES ('.implode(',', array_fill(0, count($keys), '?')).')';
    $db->prepare($sql)->execute(array_values($values));
    return (int)$db->lastInsertId();
}

function api_transfer_copy_child_profile(PDO $db, string $table, int $sourceId, int $destinationId): void {
    if (!api_table_exists($db, $table)) return;
    $query = $db->prepare('SELECT * FROM '.$table.' WHERE child_id=?');
    $query->execute([$sourceId]);
    $row = $query->fetch();
    if ($row) api_transfer_insert($db, $table, $row, ['child_id'=>$destinationId], ['child_id','created_at','updated_at']);
}

function api_transfer_child(PDO $db, array $actor, array $transfer): int {
    $sourceId = (int)$transfer['source_entity_id'];
    $sourceCampus = (int)$transfer['source_campus_id'];
    $destinationCampus = (int)$transfer['destination_campus_id'];
    $query = $db->prepare('SELECT c.*,f.campus_id AS familyCampusId,f.family_code,f.surname AS familySurname,f.phone AS familyPhone,f.email AS familyEmail,f.home_address AS familyAddress,f.notes AS familyNotes,source_class.name AS sourceClassName FROM children c JOIN families f ON f.id=c.family_id LEFT JOIN classes source_class ON source_class.id=c.class_id WHERE c.id=? AND f.campus_id=? AND c.is_active=1 FOR UPDATE');
    $query->execute([$sourceId, $sourceCampus]);
    $child = $query->fetch();
    if (!$child) api_error('TRANSFER_PERSON_NOT_AVAILABLE', 'The child is no longer active at the sending campus.', 409);
    $guardiansQuery = $db->prepare('SELECT * FROM guardians WHERE family_id=? ORDER BY is_primary DESC,id');
    $guardiansQuery->execute([(int)$child['family_id']]);
    $guardians = $guardiansQuery->fetchAll();
    if (!$guardians) api_error('TRANSFER_GUARDIAN_REQUIRED', 'Add a guardian to this child before transferring the record.', 409);
    $pickupQuery = $db->prepare('SELECT * FROM authorized_pickups WHERE family_id=? AND is_active=1 ORDER BY id');
    $pickupQuery->execute([(int)$child['family_id']]);
    $pickups = $pickupQuery->fetchAll();
    $links = [];
    if (api_table_exists($db, 'child_guardians')) {
        $linkQuery = $db->prepare('SELECT * FROM child_guardians WHERE child_id=?');
        $linkQuery->execute([$sourceId]);
        $links = $linkQuery->fetchAll();
    }
    $profiles = [];
    foreach (['child_care_profiles','child_emergency_profiles','child_ministry_profiles'] as $table) {
        if (!api_table_exists($db, $table)) continue;
        $profile = $db->prepare('SELECT * FROM '.$table.' WHERE child_id=?');
        $profile->execute([$sourceId]);
        $profiles[$table] = $profile->fetch() ?: null;
    }
    $snapshot = ['child'=>$child,'guardians'=>$guardians,'authorizedPickups'=>$pickups,'childGuardianLinks'=>$links,'profiles'=>$profiles];
    $db->prepare('INSERT INTO campus_transfer_archives(transfer_id,source_campus_id,entity_type,source_entity_id,snapshot_json) VALUES(?,?,\'CHILD\',?,?)')->execute([(int)$transfer['id'],$sourceCampus,$sourceId,json_encode($snapshot, JSON_THROW_ON_ERROR)]);

    $age = api_child_age($child['date_of_birth'] ?? null);
    $classId = null;
    if ($age !== null) {
        $classQuery = $db->prepare('SELECT id FROM classes WHERE campus_id=? AND is_active=1 AND min_age IS NOT NULL AND max_age IS NOT NULL AND ? BETWEEN min_age AND max_age ORDER BY display_order,id LIMIT 1');
        $classQuery->execute([$destinationCampus,$age]);
        $found = $classQuery->fetchColumn();
        if ($found !== false) $classId = (int)$found;
    } elseif (!empty($child['sourceClassName'])) {
        // Keep the child's existing Tribe placement when the original record
        // has no date of birth; there is no reliable age to calculate here.
        $classQuery = $db->prepare('SELECT id FROM classes WHERE campus_id=? AND name=? AND is_active=1 ORDER BY id LIMIT 1');
        $classQuery->execute([$destinationCampus,$child['sourceClassName']]);
        $found = $classQuery->fetchColumn();
        if ($found !== false) $classId = (int)$found;
    }
    if (!$classId) api_error('DESTINATION_CLASS_NOT_AVAILABLE', 'The destination campus has no active Tribe for this child’s age. Add or correct the age group before approving this transfer.', 409);
    $family = ['family_code'=>'TPK-TRANSFER-'.(int)$transfer['id'],'surname'=>$child['familySurname'],'phone'=>$child['familyPhone'],'email'=>$child['familyEmail'],'notes'=>$child['familyNotes'],'home_address'=>$child['familyAddress']];
    $destinationFamilyId = api_transfer_insert($db, 'families', $family, ['campus_id'=>$destinationCampus,'is_active'=>1], ['id','created_at','updated_at']);
    $guardianMap = [];
    foreach ($guardians as $guardian) $guardianMap[(int)$guardian['id']] = api_transfer_insert($db, 'guardians', $guardian, ['family_id'=>$destinationFamilyId], ['id','family_id','created_at','updated_at']);
    foreach ($pickups as $pickup) api_transfer_insert($db, 'authorized_pickups', $pickup, ['family_id'=>$destinationFamilyId,'is_active'=>1], ['id','family_id']);
    $childOverrides = ['family_id'=>$destinationFamilyId,'class_id'=>$classId,'is_active'=>1,'class_assignment_required'=>$classId===null?1:0,'is_first_visit'=>1,'source_system'=>'campus-transfer','source_record_key'=>'transfer:'.(int)$transfer['id']];
    $destinationChildId = api_transfer_insert($db, 'children', $child, $childOverrides, ['id','family_id','class_id','is_active','class_assignment_required','is_first_visit','source_system','source_record_key']);
    if ($links) {
        foreach ($links as $link) {
            $oldGuardianId = (int)$link['guardian_id'];
            if (isset($guardianMap[$oldGuardianId])) api_transfer_insert($db, 'child_guardians', $link, ['child_id'=>$destinationChildId,'guardian_id'=>$guardianMap[$oldGuardianId]], ['id','child_id','guardian_id']);
        }
    } else {
        foreach ($guardians as $guardian) if ((int)($guardian['is_primary'] ?? 0) === 1) api_transfer_insert($db, 'child_guardians', [], ['child_id'=>$destinationChildId,'guardian_id'=>$guardianMap[(int)$guardian['id']],'is_primary'=>1], ['id']);
    }
    foreach (array_keys($profiles) as $table) api_transfer_copy_child_profile($db, $table, $sourceId, $destinationChildId);
    $db->prepare('UPDATE children SET is_active=0 WHERE id=?')->execute([$sourceId]);
    // Hide an emptied household from the active directory while retaining the
    // original family, guardian and child rows for source-campus records.
    $db->prepare('UPDATE families SET is_active=0 WHERE id=? AND NOT EXISTS (SELECT 1 FROM children WHERE family_id=? AND is_active=1)')->execute([(int)$child['family_id'],(int)$child['family_id']]);
    $db->prepare("UPDATE campus_transfers SET destination_entity_id=?,status='COMPLETED',destination_decided_by_staff_user_id=?,destination_decision_at=NOW() WHERE id=?")->execute([$destinationChildId,(int)$actor['id'],(int)$transfer['id']]);
    $targetActor = $actor; $targetActor['campus_id']=$destinationCampus;
    api_audit($db, $actor, 'CHILD_TRANSFERRED_OUT', 'Child', $sourceId, ['transferId'=>(int)$transfer['id'],'destinationCampusId'=>$destinationCampus]);
    api_audit($db, $targetActor, 'CHILD_TRANSFERRED_IN', 'Child', $destinationChildId, ['transferId'=>(int)$transfer['id'],'sourceCampusId'=>$sourceCampus]);
    return $destinationChildId;
}

function api_transfer_teacher(PDO $db, array $actor, array $transfer): int {
    $id=(int)$transfer['source_entity_id'];$sourceCampus=(int)$transfer['source_campus_id'];$destinationCampus=(int)$transfer['destination_campus_id'];
    $query=$db->prepare("SELECT s.*,p.* FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE s.id=? AND s.campus_id=? AND s.access_level='TPK_ADMIN' AND s.is_active=1 AND s.account_status='VERIFIED' AND s.team_status<>'INACTIVE' FOR UPDATE");
    $query->execute([$id,$sourceCampus]);$profile=$query->fetch();
    if(!$profile)api_error('TRANSFER_PERSON_NOT_AVAILABLE','The teacher is no longer active at the sending campus.',409);
    $roster=[];
    if(api_table_exists($db,'roster_assignments')){$r=$db->prepare('SELECT ra.* FROM roster_assignments ra WHERE ra.user_id=? ORDER BY ra.assignment_date,ra.id');$r->execute([$id]);$roster=$r->fetchAll();}
    $db->prepare('INSERT INTO campus_transfer_archives(transfer_id,source_campus_id,entity_type,source_entity_id,snapshot_json) VALUES(?,?,\'TEACHER\',?,?)')->execute([(int)$transfer['id'],$sourceCampus,$id,json_encode(['staffProfile'=>$profile,'upcomingRosterAssignments'=>$roster],JSON_THROW_ON_ERROR)]);
    $db->prepare('UPDATE staff_users SET campus_id=? WHERE id=? AND campus_id=?')->execute([$destinationCampus,$id,$sourceCampus]);
    if(api_table_exists($db,'teachers'))$db->prepare('UPDATE teachers SET campus_id=? WHERE staff_user_id=? AND campus_id=?')->execute([$destinationCampus,$id,$sourceCampus]);
    $db->prepare("UPDATE campus_transfers SET destination_entity_id=?,status='COMPLETED',destination_decided_by_staff_user_id=?,destination_decision_at=NOW() WHERE id=?")->execute([$id,(int)$actor['id'],(int)$transfer['id']]);
    $targetActor=$actor;$targetActor['campus_id']=$destinationCampus;
    api_audit($db,$actor,'TEACHER_TRANSFERRED_OUT','StaffUser',$id,['transferId'=>(int)$transfer['id'],'destinationCampusId'=>$destinationCampus]);
    api_audit($db,$targetActor,'TEACHER_TRANSFERRED_IN','StaffUser',$id,['transferId'=>(int)$transfer['id'],'sourceCampusId'=>$sourceCampus]);
    return $id;
}

function api_transfer_decision(PDO $db, int $id): never {
    $actor=api_actor($db,true);api_transfer_ready($db);$input=api_input();$choice=strtoupper((string)($input['decision']??''));
    if(!in_array($choice,['APPROVE','DECLINE'],true))api_error('VALIDATION_ERROR','Choose approve or decline.',422);
    $db->beginTransaction();
    try{
        $query=$db->prepare('SELECT * FROM campus_transfers WHERE id=? FOR UPDATE');$query->execute([$id]);$transfer=$query->fetch();
        if(!$transfer){$db->rollBack();api_error('TRANSFER_NOT_FOUND','This transfer is no longer available.',404);}
        $campus=(int)$actor['campus_id'];
        if($transfer['status']==='PENDING_SOURCE'&&(int)$transfer['source_campus_id']===$campus){
            if($choice==='DECLINE'){$db->prepare("UPDATE campus_transfers SET status='DECLINED_SOURCE',source_decided_by_staff_user_id=?,source_decision_at=NOW() WHERE id=?")->execute([(int)$actor['id'],$id]);$action='TRANSFER_DECLINED_AT_SOURCE';}
            else{$db->prepare("UPDATE campus_transfers SET status='PENDING_DESTINATION',source_decided_by_staff_user_id=?,source_decision_at=NOW() WHERE id=?")->execute([(int)$actor['id'],$id]);$action='TRANSFER_APPROVED_AT_SOURCE';}
            api_audit($db,$actor,$action,$transfer['entity_type']==='CHILD'?'Child':'StaffUser',(int)$transfer['source_entity_id'],['transferId'=>$id,'destinationCampusId'=>(int)$transfer['destination_campus_id']]);
            $db->commit();api_ok(['id'=>$id,'status'=>$choice==='DECLINE'?'DECLINED_SOURCE':'PENDING_DESTINATION']);
        }
        if($transfer['status']!=='PENDING_DESTINATION'||(int)$transfer['destination_campus_id']!==$campus){$db->rollBack();api_error('TRANSFER_DECISION_NOT_AVAILABLE','Only the Super Admin at the campus currently responsible can decide this request.',403);}
        if($choice==='DECLINE'){$db->prepare("UPDATE campus_transfers SET status='DECLINED_DESTINATION',destination_decided_by_staff_user_id=?,destination_decision_at=NOW() WHERE id=?")->execute([(int)$actor['id'],$id]);api_audit($db,$actor,'TRANSFER_DECLINED_AT_DESTINATION',$transfer['entity_type']==='CHILD'?'Child':'StaffUser',(int)$transfer['source_entity_id'],['transferId'=>$id]);$db->commit();api_ok(['id'=>$id,'status'=>'DECLINED_DESTINATION']);}
        $newId=$transfer['entity_type']==='CHILD'?api_transfer_child($db,$actor,$transfer):api_transfer_teacher($db,$actor,$transfer);
        $db->commit();api_ok(['id'=>$id,'status'=>'COMPLETED','destinationEntityId'=>$newId]);
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
