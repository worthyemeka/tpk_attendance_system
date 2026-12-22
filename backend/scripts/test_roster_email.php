<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') exit(1);
require dirname(__DIR__).'/public/notification-delivery.php';

function verify_mail(bool $ok,string $message):void {
    if(!$ok)throw new RuntimeException($message);
}
// In-memory fixtures. The delivery upsert is the only MySQL-specific statement.
class RosterFixtures extends PDO {
    public function prepare(string $query,array $options=[]): PDOStatement|false {
        return parent::prepare(str_replace(' ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)','',$query),$options);
    }
}
$db=new RosterFixtures('sqlite::memory:');
$db->exec("CREATE TABLE staff_users(id,campus_id TEXT,name,email,is_active,team_status,account_status,access_level);
CREATE TABLE roster_month_states(campus_id TEXT,roster_month,status);
INSERT INTO roster_month_states VALUES ('1','2026-12-01','PUBLISHED');
CREATE TABLE teacher_profiles(staff_user_id,whatsapp_number_normalized);
CREATE TABLE duty_types(id,name);
CREATE TABLE classes(id,campus_id TEXT,name);
CREATE TABLE service_sessions(id,campus_id TEXT,name,starts_at);
CREATE TABLE roster_assignments(id INTEGER PRIMARY KEY,user_id,assignment_date,service_session_id,duty_type_id,class_id,status);
CREATE TABLE staff_notification_preferences(staff_user_id TEXT,whatsapp_enabled,push_enabled,email_enabled,whatsapp_consent,whatsapp_consent_at,whatsapp_withdrawn_at);
CREATE TABLE staff_notification_category_preferences(staff_user_id TEXT,category,whatsapp_enabled,push_enabled,email_enabled);
CREATE TABLE notifications(id INTEGER PRIMARY KEY,campus_id TEXT,staff_user_id TEXT,type,category,importance,title,body,target_path,dedupe_key TEXT UNIQUE,metadata_json);
CREATE TABLE notification_deliveries(id INTEGER PRIMARY KEY,notification_id,staff_user_id,channel,recipient,provider,status,attempted_at,sent_at,failed_at,failure_reason);
INSERT INTO staff_users VALUES ('1','1','Ella','ella@example.org',1,'ACTIVE','VERIFIED','TPK_ADMIN'),
('2','1','Dan','dan@example.org',1,'ACTIVE','VERIFIED','TPK_ADMIN'),('3','2','Ada','ada@example.org',1,'ACTIVE','VERIFIED','TPK_ADMIN');
INSERT INTO staff_notification_preferences VALUES ('1',0,0,1,0,NULL,NULL),('2',0,0,1,0,NULL,NULL);
INSERT INTO staff_notification_category_preferences VALUES ('1','SYSTEM',0,0,0),('2','ROSTER_UPDATES',0,0,0);
INSERT INTO duty_types VALUES (1,'Class teacher'),(2,'Prayers'),(3,'Assembly');
INSERT INTO classes VALUES (5,'1','Tribe A');
INSERT INTO service_sessions VALUES (1,'1','First Service','08:30'),(3,'1','Third Service','12:00');
INSERT INTO roster_assignments VALUES (1,'1','2026-12-06',3,1,5,'ASSIGNED'),(2,'1','2026-12-06',1,3,NULL,'ASSIGNED'),
(3,'1','2026-12-10',NULL,2,NULL,'ASSIGNED'),(4,'2','2026-12-13',1,1,5,'ASSIGNED'),
(5,'1','2026-12-20',1,3,NULL,'CANCELLED'),(6,'3','2026-12-20',1,3,NULL,'ASSIGNED'),
(7,'1','2027-01-03',3,1,5,'ASSIGNED'),(8,'1','2026-12-27',1,3,NULL,'REPLACED');");
foreach(['WHATSAPP_ENABLED=false','TPK_PUSH_NOTIFICATIONS_ENABLED=false','TPK_EMAIL_NOTIFICATIONS_ENABLED=true',
    'TPK_FRONTEND_URL=https://test.example.org','TPK_EMAIL_FROM=fixture@gmail.com','TPK_EMAIL_PROVIDER=GMAIL',
    'TPK_GMAIL_APP_PASSWORD='] as $setting)putenv($setting);
verify_mail(!tpk_mail_ready(),'No Gmail password configured');
putenv('TPK_GMAIL_APP_PASSWORD=fixture-only');
verify_mail(tpk_mail_ready(),'Gmail transport unavailable');
$publish=fn()=>api_create_roster_publication_notifications($db,['campus_id'=>1],'2026-12','2026-12-01');
verify_mail($publish()===['teachers'=>2,'created'=>2,'emailsQueued'=>1],'Scoped to campus, one email per opted-in teacher');
verify_mail($publish()['created']===0,'Unchanged roster duplicated');
$delivery=$db->query("SELECT * FROM notification_deliveries WHERE channel='EMAIL' AND status='PENDING'")->fetch(PDO::FETCH_ASSOC);
$capture=function($from,$to,$subject,$message,$id) {
    verify_mail($to==='ella@example.org' && str_contains($subject,'December 2026'),'Recipient and month');
    verify_mail(strpos($message,'First Service')<strpos($message,'Third Service') && str_contains($message,'Class teacher · Tribe A'),'Ordered roles and class');
    verify_mail(str_contains($message,'Prayers') && !str_contains($message,'13 December') && !str_contains($message,'20 December')
        && !str_contains($message,'27 December') && !str_contains($message,'January'),'Unrelated roles leaked');
    verify_mail(str_contains($message,'/account/roster?month=2026-12'),'Roster link');
    $mime=tpk_gmail_message($from,$to,$subject,$message,'fixture');
    verify_mail(str_contains(base64_decode(explode("\r\n\r\n",$mime,2)[1]),'Third Service'),'Encoded body');
    return 'captured';
};
verify_mail(tpk_notification_send_email($db,$delivery,$capture)==='captured','Capture failed');
$db->exec("UPDATE staff_notification_preferences SET email_enabled=0");
try{tpk_notification_send_email($db,$delivery,$capture);throw new RuntimeException('Opt out ignored');}
catch(DomainException $e){verify_mail($e->getMessage()==='PREFERENCE_DISABLED','Incorrect opt out reason');}
$db->exec("UPDATE roster_assignments SET status='CANCELLED' WHERE id=1");
verify_mail($publish()===['teachers'=>2,'created'=>1,'emailsQueued'=>0],'Changed schedule and consent');
$db->exec("UPDATE staff_notification_preferences SET email_enabled=1");
try{tpk_notification_send_email($db,$delivery,$capture);throw new RuntimeException('Superseded roster sent');}
catch(DomainException $e){verify_mail($e->getMessage()==='ROSTER_CHANGED','Incorrect superseded reason');}
$db->exec("UPDATE roster_assignments SET status='ASSIGNED' WHERE id=1");
$db->exec("UPDATE roster_month_states SET status='DRAFT'");
try{tpk_notification_send_email($db,$delivery,$capture);throw new RuntimeException('Withdrawn roster sent');}
catch(DomainException $e){verify_mail($e->getMessage()==='ROSTER_CHANGED','Incorrect withdrawal reason');}
echo "PASS: monthly publication, single-recipient email, campus, duties, preferences and deduplication. No network.\n";
