<?php
declare(strict_types=1);
require_once __DIR__ . '/../backend/public/workspace-roles.php';

function api_error(string $code,string $message,int $status): never {throw new RuntimeException($message,$status);}
function check(bool $condition): void {if (!$condition) throw new RuntimeException("Unexpected access decision");}
$db=new PDO('sqlite::memory:');
$db->exec('CREATE TABLE staff_workspace_roles(staff_user_id INTEGER,is_minister INTEGER,global_admin INTEGER)');
$db->exec('INSERT INTO staff_workspace_roles VALUES(1,1,1),(3,1,0)');
$db->exec("CREATE TABLE campuses(id INTEGER,code TEXT)");
$db->exec("INSERT INTO campuses VALUES(1,'PETRA-LEKKI'),(2,'PETRA-MABUSHI'),(3,'OTHER')");
$super=['id'=>1,'access_level'=>'TPK_SUPER_ADMIN','campus_id'=>1];
check(workspace_actor($db,$super)['campus_id']===1);
$_SERVER['HTTP_X_TPK_CAMPUS']='PETRA-MABUSHI';
check(workspace_actor($db,$super)['campus_id']===2);
check(workspace_actor($db,$super)['home_campus_id']===1);
check(workspace_role($db,3,'TPK_ADMIN')['badge']==='minister');
check(workspace_role($db,2,'TPK_SUPER_ADMIN')['badge']==='admin');
check(workspace_role($db,4,'TPK_ADMIN')['badge']==='teacher');
foreach ([[2,'TPK_SUPER_ADMIN'],[3,'TPK_SUPER_ADMIN'],[4,'TPK_ADMIN'],[1,'TPK_ADMIN'],[4,'EVENT_VOLUNTEER'],[1,'TPK_SUPER_ADMIN']] as [$id,$level]){
  if ($id===1 && $level==='TPK_SUPER_ADMIN') $_SERVER['HTTP_X_TPK_CAMPUS']='OTHER';
  try {workspace_actor($db,['id'=>$id,'access_level'=>$level,'campus_id'=>1]); check(false);}
  catch(RuntimeException $e){check($e->getCode()===403);}
}
echo "PASS: explicit global grant, two-campus boundary, minister title, campus admins, revoked privilege and badge colours\n";
