<?php
declare(strict_types=1);
require_once __DIR__.'/family-lookup.php';

/** Reuse saved family/guardian identities; never create an arrival or pickup code. */
function tpk_sibling_draft(PDO $db,int $campus,array $child): array {
    if($error=tpk_registration_age_error([$child]))api_error($error['code'],$error['message'],422);
    $first=preg_replace('/\s+/u',' ',trim((string)($child['firstName']??'')));$last=preg_replace('/\s+/u',' ',trim((string)($child['lastName']??'')));$dob=(string)($child['dateOfBirth']??'');
    $gender=strtoupper(trim((string)($child['gender']??'')));$care=trim((string)($child['careInformation']??''));
    if(!$first||!$last||strlen($first)>100||strlen($last)>100||strlen($care)>4000||!in_array($gender,['MALE','FEMALE'],true))api_error('VALIDATION_ERROR','Complete the child’s name, birth date and gender.',422);
    $zone=new DateTimeZone('Africa/Lagos');$age=(new DateTimeImmutable($dob,$zone))->diff(new DateTimeImmutable('today',$zone))->y;
    $s=$db->prepare('SELECT id FROM classes WHERE campus_id=? AND is_active=1 AND ? BETWEEN min_age AND max_age ORDER BY display_order,id LIMIT 1');$s->execute([$campus,$age]);$class=(int)$s->fetchColumn();
    if(!$class)api_error('CLASS_NOT_AVAILABLE','No class matches this child’s age. Please ask the TPK team for help.',422);
    return compact('first','last','dob','gender','care','class');
}
function tpk_link_family_guardians(PDO $db,int $family,int $child): void {
    $s=$db->prepare('INSERT INTO child_guardians(child_id,guardian_id,relationship,is_primary,authorised_pickup) SELECT ?,id,relationship,is_primary,is_authorized FROM guardians WHERE family_id=?');$s->execute([$child,$family]);
}
function api_parent_family_access(PDO $db): never {
    if(!api_table_exists($db,'parent_family_access'))api_error('FEATURE_NOT_READY','Sibling registration is being prepared. Please ask the TPK team for help.',503);
    $v=api_input();$phone=tpk_family_phone($v['phone']??null);$first=trim((string)($v['firstName']??''));$last=trim((string)($v['lastName']??''));$dob=(string)($v['dateOfBirth']??'');
    $key=hash('sha256',($_SERVER['REMOTE_ADDR']??'unknown').'|'.($phone??'invalid'));$window=(int)floor(time()/900);
    $s=$db->prepare('INSERT INTO public_family_rate_limits(rate_key,window_start,attempts) VALUES(?,?,1) ON DUPLICATE KEY UPDATE attempts=attempts+1');$s->execute([$key,$window]);
    $s=$db->prepare('SELECT attempts FROM public_family_rate_limits WHERE rate_key=? AND window_start=?');$s->execute([$key,$window]);if((int)$s->fetchColumn()>8)api_error('TOO_MANY_ATTEMPTS','Please wait 15 minutes before trying again, or ask the TPK team for help.',429);
    if(!$phone||!$first||!$last||!preg_match('/^\d{4}-\d{2}-\d{2}$/',$dob))api_error('VALIDATION_ERROR','Enter the registered guardian phone number and the details of a child already in your family.',422);
    $campus=tpk_regular_campus($db);if(!$campus)api_error('CAMPUS_NOT_CONFIGURED','Please contact the TPK team.',503);
    // Compare all name parts, allowing extra spaces or middle names split across fields.
    $name=preg_replace('/\s+/u',' ',trim($first.' '.$last));
    $s=$db->prepare("SELECT DISTINCT g.id,g.family_id,g.phone,g.secondary_phone
        FROM guardians g JOIN families f ON f.id=g.family_id
        JOIN child_guardians cg ON cg.guardian_id=g.id
        JOIN children c ON c.id=cg.child_id AND c.family_id=f.id
        WHERE f.campus_id=? AND f.is_active=1 AND c.is_active=1 AND c.date_of_birth=?
        AND REGEXP_REPLACE(TRIM(CONCAT(c.first_name,' ',c.last_name)),'[[:space:]]+',' ')=?");
    $s->execute([(int)$campus['id'],$dob,$name]);$matches=[];
    foreach($s->fetchAll() as $row)if(tpk_family_phone($row['phone'])===$phone||tpk_family_phone($row['secondary_phone'])===$phone)$matches[$row['family_id']]=$row;
    if(count($matches)!==1)api_error('FAMILY_NOT_VERIFIED','We couldn’t confirm those details. Use the phone number on file and the registered child’s full name, including any middle names, and date of birth. If they still don’t match, ask a Super Admin to add the sibling.',422);
    $guardian=array_values($matches)[0];$token=bin2hex(random_bytes(32));
    $s=$db->prepare('INSERT INTO parent_family_access(token_hash,family_id,guardian_id,expires_at) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL 30 MINUTE))');$s->execute([hash('sha256',$token),$guardian['family_id'],$guardian['id']]);
    api_ok(['familyToken'=>$token,'expiresInSeconds'=>1800]);
}
function api_parent_add_sibling(PDO $db): never {
    if(!api_table_exists($db,'parent_family_access'))api_error('FEATURE_NOT_READY','Sibling registration is being prepared. Please ask the TPK team for help.',503);
    $v=api_input();$token=(string)($v['familyToken']??'');$child=$v['child']??null;
    if(!preg_match('/^[a-f0-9]{64}$/',$token)||!is_array($child))api_error('FAMILY_ACCESS_REQUIRED','Confirm your family before adding a sibling.',403);
    $db->beginTransaction();try{
        $s=$db->prepare('SELECT a.id,a.family_id,a.guardian_id,a.used_at,a.request_hash,a.child_id,f.campus_id FROM parent_family_access a JOIN families f ON f.id=a.family_id JOIN guardians g ON g.id=a.guardian_id AND g.family_id=f.id WHERE a.token_hash=? AND a.expires_at>NOW() AND f.is_active=1 FOR UPDATE');$s->execute([hash('sha256',$token)]);$access=$s->fetch();
        if(!$access)api_error('FAMILY_ACCESS_EXPIRED','Your family confirmation has expired or was used. Please confirm the details again.',403);
        $s=$db->prepare('SELECT id FROM families WHERE id=? FOR UPDATE');$s->execute([$access['family_id']]);
        $draft=tpk_sibling_draft($db,(int)$access['campus_id'],$child);
        $hash=hash('sha256',json_encode([$draft['first'],$draft['last'],$draft['dob'],$draft['gender'],$draft['care']]));
        if($access['used_at']){if(!hash_equals((string)$access['request_hash'],$hash))api_error('FAMILY_ACCESS_USED','This family confirmation was already used. Confirm your family again to add another child.',409);$db->commit();api_ok(['id'=>(int)$access['child_id'],'firstName'=>$draft['first'],'lastName'=>$draft['last'],'registrationOnly'=>true],201);}
        $s=$db->prepare('SELECT id FROM children WHERE family_id=? AND first_name=? AND last_name=? AND date_of_birth=? LIMIT 1');$s->execute([$access['family_id'],$draft['first'],$draft['last'],$draft['dob']]);
        if($s->fetchColumn())api_error('DUPLICATE_CHILD','This child is already registered in your family. No duplicate was created.',409);
        $s=$db->prepare("INSERT INTO children(family_id,class_id,first_name,last_name,date_of_birth,gender,joined_at,is_active,is_first_visit,class_assignment_required,source_system,source_record_key) VALUES(?,?,?,?,?,?,CURDATE(),1,1,0,'parent-sibling-registration',?)");$s->execute([$access['family_id'],$draft['class'],$draft['first'],$draft['last'],$draft['dob'],$draft['gender'],'access:'.$access['id']]);$id=(int)$db->lastInsertId();
        tpk_link_family_guardians($db,(int)$access['family_id'],$id);
        if($draft['care']!=='')$db->prepare('INSERT INTO child_care_profiles(child_id,other_relevant_care_information) VALUES(?,?)')->execute([$id,$draft['care']]);
        $db->prepare('UPDATE parent_family_access SET used_at=NOW(),request_hash=?,child_id=? WHERE id=?')->execute([$hash,$id,$access['id']]);
        audit($db,(int)$access['campus_id'],'PARENT_SIBLING_REGISTERED','Child',$id,['familyId'=>(int)$access['family_id'],'registrationOnly'=>true]);$db->commit();
        api_ok(['id'=>$id,'firstName'=>$draft['first'],'lastName'=>$draft['last'],'registrationOnly'=>true],201);
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
