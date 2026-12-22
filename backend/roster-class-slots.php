<?php
declare(strict_types=1);

/** Count teaching slots from configured class IDs, not a fixed A/B/C name list. */
function tpk_roster_unfilled_slots(array $classes, array $sundays, array $assignments, ?array $sessions=null): int {
    $slots=$sessions===null ? [['code'=>'FIRST_SERVICE_TEAM']] : [];
    foreach($classes as $class)$slots[]=['code'=>'CLASS_TEACHER','classId'=>(int)$class['id']];
    foreach(['TEACHER_AT_DOOR','ASSEMBLY','ATTENDANCE','HEAD_OF_SERVICE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2'] as $code)$slots[]=['code'=>$code];
    $filled=[];
    foreach($assignments as $row){
        if(in_array($row['status']??'', ['CANCELLED','REPLACED'],true))continue;
        $session=$sessions===null ? 0 : (int)($row['serviceSessionId']??0);
        $class=$row['dutyCode']==='CLASS_TEACHER' ? (int)($row['classId']??0) : 0;
        $filled[$row['assignmentDate']][$session][$row['dutyCode']][$class]=true;
    }
    $unfilled=0;
    $sessions??=array_map(fn($date)=>['serviceDate'=>$date,'id'=>0],$sundays);
    foreach($sessions as $session){
        $date=$session['serviceDate'];
        if(!in_array($date,$sundays,true))continue;
        foreach($slots as $slot){
            if(empty($filled[$date][(int)$session['id']][$slot['code']][$slot['classId']??0]))$unfilled++;
        }
    }
    return $unfilled;
}
