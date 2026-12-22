<?php
declare(strict_types=1);
require dirname(__DIR__).'/roster-class-slots.php';
function check_slots(bool $ok,string $message): void {if(!$ok)throw new RuntimeException($message);}
$classes=[['id'=>2,'name'=>'Tribe A'],['id'=>3,'name'=>'Tribe B'],['id'=>4,'name'=>'Tribe C'],['id'=>1,'name'=>'TribePetra Teens']];
$date='2026-10-11';
check_slots(tpk_roster_unfilled_slots($classes,[$date],[])===11,'All four classes must count as required slots.');
$assignment=['assignmentDate'=>$date,'dutyCode'=>'CLASS_TEACHER','classId'=>1,'status'=>'ASSIGNED'];
check_slots(tpk_roster_unfilled_slots($classes,[$date],[$assignment])===10,'A Teens assignment must fill its own slot.');
check_slots(tpk_roster_unfilled_slots($classes,[$date],[$assignment,$assignment])===10,'Two teachers fill only one class slot.');
check_slots(tpk_roster_unfilled_slots($classes,[$date],[array_merge($assignment,['status'=>'CANCELLED'])])===11,'Cancelled assignments cannot fill a slot.');
check_slots(tpk_roster_unfilled_slots($classes,[$date],[array_merge($assignment,['assignmentDate'=>'2026-10-18'])])===11,'Another date cannot fill this Sunday.');
$classes[3]['name']='Renamed Teens';
check_slots(tpk_roster_unfilled_slots($classes,[$date],[$assignment])===10,'Matching must use class ID, not name.');
check_slots(tpk_roster_unfilled_slots($classes,[],[])===0,'Empty dates have no required slots.');
$sessions=array_map(fn($id)=>['id'=>$id,'serviceDate'=>$date],[1,2,3]);
$assigned=$assignment+['serviceSessionId'=>1];
check_slots(tpk_roster_unfilled_slots($classes,[$date],[$assigned],$sessions)===29,'One teacher fills exactly one of thirty roles.');
check_slots(tpk_roster_unfilled_slots($classes,[$date],[$assigned],array_slice($sessions,0,1))===9,'One service needs one set of roles.');
check_slots(tpk_roster_unfilled_slots($classes,[$date],[$assigned],array_slice($sessions,0,2))===19,'Two services need two sets.');
check_slots(tpk_roster_unfilled_slots($classes,[$date],[$assigned],[])===0,'Unscheduled days have no open slots.');
echo "PASS: Teens and any configured classes included in unfilled totals; class IDs survive renames; duplicate/cancelled/wrong-date assignments handled.\n";
