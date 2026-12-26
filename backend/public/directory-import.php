<?php
declare(strict_types=1);

function directory_import(PDO $db,int $campus,array $rows):array {
    if (!$rows || count($rows)>1000) throw new InvalidArgumentException('Choose 1–1000 records.');
    $query=function($sql,...$values)use($db){$s=$db->prepare($sql);$s->execute($values);return $s;};
    $phone=function($v){
        $n=preg_replace('/\D/','',(string)$v);
        return tpk_normalize_nigerian_phone(strlen($n)===10?'0'.$n:$n);
    };
    $split=fn($name)=>array_pad(preg_split('/\s+/',trim($name),2),2,'');
    $db->beginTransaction();
    try {
        if(!$query('SELECT id FROM campuses WHERE id=? FOR UPDATE',$campus)->fetchColumn())throw new InvalidArgumentException('Select a campus.');
        $contacts=[];
        foreach($query('SELECT g.* FROM guardians g JOIN families f ON f.id=g.family_id WHERE f.campus_id=?',$campus) as $g){
            foreach([$phone($g['phone']),$phone($g['secondary_phone']),strtolower(trim($g['email']??''))] as $key)if($key)$contacts[$key][$g['id']]=$g;
        }
        $created=0;$guardians=0;$skipped=[];$review=[];
        foreach($rows as $i=>$row){
            if(!is_array($row))throw new InvalidArgumentException('Invalid row.');
            $get=fn($key)=>trim((string)($row[$key]??''));
            $name=$get('child'); $adult=$get('guardian'); $birth=$get('dob');
            $tel=$phone($get('phone')); $other=$phone($get('second'));$email=strtolower($get('email'));
            if(!$name&&!$adult){$skipped[]=$i+1;continue;}
            if(strlen($name)>100||strlen($adult)>100||strlen($email)>150||($email&&!filter_var($email,FILTER_VALIDATE_EMAIL))||($get('phone')&&!$tel)||($get('second')&&!$other)){
                throw new InvalidArgumentException('Check names, phone or email in row '.($i+1));
            }
            $key=hash('sha256',strtolower(json_encode([$campus,$name,$adult,$birth,$tel,$email])));
            if($name&&$query('SELECT c.id FROM children c JOIN families f ON f.id=c.family_id WHERE f.campus_id=? AND c.source_record_key=?',$campus,$key)->fetchColumn()){$skipped[]=$i+1;continue;}
            $matches=($contacts[$tel]??[])+($contacts[$email]??[])+($contacts[$other]??[]);
            $g=reset($matches);$guardianId=array_key_first($matches);
            if(count($matches)>1||($g&&(($adult&&strcasecmp(trim($g['first_name'].' '.$g['last_name']),$adult))||($email&&$g['email']&&strcasecmp($email,$g['email']))))){
                $review[]=$i+1;continue;
            }
            [$first,$last]=$split($name);
            [$af,$al]=$split($adult);
            if($g){
                $family=$g['family_id'];
                if(!$name||$query('SELECT id FROM children WHERE family_id=? AND first_name=? AND last_name=?',$family,$first,$last)->fetchColumn()){$skipped[]=$i+1;continue;}
            }else{
                $query('INSERT INTO families(campus_id,family_code,surname,phone,email) VALUES(?,?,?,?,?)',$campus,'TPK-'.date('Y').'-'.strtoupper(bin2hex(random_bytes(5))),$last?:($al?:($first?:$af)),$tel,$email?:null);
                $family=$db->lastInsertId();
                if($adult||$tel||$email){
                    $query("INSERT INTO guardians(family_id,first_name,last_name,phone,secondary_phone,email,relationship,is_primary,is_authorized) VALUES(?,?,?,?,?,?,?,1,0)",$family,$af,$al,$tel??'',$other,$email?:null,$get('relationship')?:'Guardian');
                    $id=$db->lastInsertId();$guardianId=$id;$guardians++;
                    foreach([$tel,$other,$email] as $k)if($k)$contacts[$k][$id]=['first_name'=>$af,'last_name'=>$al,'email'=>$email,'family_id'=>$family];
                }
            }
            if(!$name)continue;
            $dob=null;$class=null;$notes=$get('notes');
            if($birth){
                $date=DateTimeImmutable::createFromFormat('!Y-m-d',$birth);
                if($date&&$date->format('Y-m-d')===$birth&&$date<=new DateTimeImmutable('today')){
                    $dob=$birth;
                    $class=$query('SELECT id FROM classes WHERE campus_id=? AND is_active=1 AND TIMESTAMPDIFF(YEAR,?,CURDATE()) BETWEEN min_age AND max_age LIMIT 1',$campus,$dob)->fetchColumn()?:null;
                }else $notes=trim($notes."\nBirthday as provided: ".$birth);
            }
            $gender=strtoupper($get('gender'));
            $query("INSERT INTO children(family_id,class_id,first_name,last_name,date_of_birth,gender,medical_notes,safeguarding_notes,joined_at,class_assignment_required,source_system,source_record_key) VALUES(?,?,?,?,?,?,?,?,CURDATE(),?,'directory-import',?)",$family,$class,$first,$last,$dob,in_array($gender,['MALE','FEMALE'])?$gender:'UNSPECIFIED',$get('needs')?:null,$notes?:null,$class?0:1,$key);
            $childId=$db->lastInsertId();
            if($guardianId)$query('INSERT INTO child_guardians(child_id,guardian_id,relationship,is_primary,authorised_pickup) VALUES(?,?,?,1,0)',$childId,$guardianId,$get('relationship')?:($g['relationship']??'Guardian'));
            $created++;
        }
        $db->commit();
        return compact('created','guardians','skipped','review');
    }catch(Throwable $e){$db->rollBack();throw $e;}
}
