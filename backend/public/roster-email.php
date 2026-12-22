<?php
declare(strict_types=1);

// Only the PHP worker has access to sender credentials. Never return provider
// bodies (which may contain addresses) or credentials in delivery logs.
final class TpkEmailTransportError extends RuntimeException {
    public function __construct(string $reason, public bool $retryable) {
        parent::__construct($reason);
    }
}

function tpk_mail_provider(): string {
    return strtoupper(trim((string)(getenv('TPK_EMAIL_PROVIDER') ?: 'TPK_MAIL')));
}

function tpk_mail_ready(): bool {
    $from = trim((string)getenv('TPK_EMAIL_FROM'));
    if (!tpk_notification_global_enabled('TPK_EMAIL_NOTIFICATIONS_ENABLED') ||
        !filter_var($from,FILTER_VALIDATE_EMAIL)) return false;
    try { tpk_notification_url('/account/roster'); }
    catch (RuntimeException $error) { return false; }
    return match (tpk_mail_provider()) {
        'GMAIL' => str_ends_with(strtolower($from),'@gmail.com') && trim((string)getenv('TPK_GMAIL_APP_PASSWORD')) !== ''
            && function_exists('curl_version') && in_array('smtps',curl_version()['protocols'],true),
        'RESEND' => trim((string)getenv('RESEND_API_KEY')) !== '' && function_exists('curl_init'),
        'TPK_MAIL' => function_exists('mail'),
        default => false,
    };
}

function tpk_roster_email_text(string $name, string $month, array $duties, string $url): string {
    $lines = ["Hello {$name},", "", "Here are your TribePetra Kids duties for {$month}.", ''];
    $date = null;
    foreach ($duties as $duty) {
        if ($date !== $duty['date']) {
            $date = $duty['date'];
            $lines[] = (new DateTimeImmutable($date))->format('l, j F');
        }
        $lines[] = '  • '.($duty['service'] ?: 'Non-teaching duty').' — '.$duty['role'].
            ($duty['class'] ? ' · '.$duty['class'] : '');
    }
    return implode("\n",$lines)."\n\nView the roster and check for changes:\n{$url}\n\nThank you for serving!\nTribePetra Kids";
}

function tpk_gmail_message(string $from,string $to,string $subject,string $text,string $key): string {
    $encoded = mb_encode_mimeheader($subject,'UTF-8','B',"\r\n",9);
    return implode("\r\n",[
        'Date: '.date(DATE_RFC2822), "From: TribePetra Kids <{$from}>", "To: <{$to}>",
        'Subject: '.$encoded, "Message-ID: <{$key}@gmail.com>", 'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',
        chunk_split(base64_encode(str_replace("\n","\r\n",str_replace("\r",'',$text))))
    ]);
}

function tpk_email_transport(string $from,string $to,string $subject,string $text,int $id): string {
    if (!tpk_mail_ready()) throw new RuntimeException('Email setup incomplete');
    $subject = preg_replace('/[\r\n]+/',' ',$subject);
    $provider = tpk_mail_provider();
    $key = 'tpk-delivery-'.$id.'-'.substr(hash('sha256',$from.'|'.$to.'|'.$subject),0,20);
    if ($provider === 'TPK_MAIL') {
        $headers = "From: TribePetra Kids <{$from}>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8";
        if (!@mail($to,$subject,$text,$headers)) throw new TpkEmailTransportError('MAIL_FAILED',false);
        return 'accepted';
    }
    $gmail = $provider === 'GMAIL';
    $ch = curl_init($gmail ? 'smtps://smtp.gmail.com:465' : 'https://api.resend.com/emails');
    curl_setopt_array($ch,[CURLOPT_CONNECTTIMEOUT=>6,CURLOPT_TIMEOUT=>20,CURLOPT_RETURNTRANSFER=>true,
        CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2]);
    if ($gmail) {
        $stream = fopen('php://memory','r+');
        fwrite($stream,tpk_gmail_message($from,$to,$subject,$text,$key));
        rewind($stream);
        curl_setopt_array($ch,[CURLOPT_USERNAME=>$from,CURLOPT_PASSWORD=>preg_replace('/\s+/','',(string)getenv('TPK_GMAIL_APP_PASSWORD')),
            CURLOPT_MAIL_FROM=>"<{$from}>",CURLOPT_MAIL_RCPT=>["<{$to}>"],CURLOPT_UPLOAD=>true,CURLOPT_INFILE=>$stream]);
    } else {
        curl_setopt_array($ch,[CURLOPT_POST=>true,CURLOPT_HTTPHEADER=>['Content-Type: application/json',
            'Authorization: Bearer '.trim((string)getenv('RESEND_API_KEY')),'Idempotency-Key: '.$key],
            CURLOPT_POSTFIELDS=>json_encode(['from'=>"TribePetra Kids <{$from}>",'to'=>[$to],'subject'=>$subject,'text'=>$text],JSON_THROW_ON_ERROR)]);
    }
    $response = curl_exec($ch);
    $status = (int)curl_getinfo($ch,CURLINFO_RESPONSE_CODE);
    $errno = curl_errno($ch);
    if ($gmail) fclose($stream);
    if ($response === false || $status < 200 || $status >= 300) {
        // A timed-out SMTP DATA command may already have been accepted.
        $retry = $gmail ? ($status>=400 && $status<500) || in_array($errno,[6,7],true)
            : $status===0 || $status===429 || $status>=500;
        throw new TpkEmailTransportError($provider.'_ERROR_'.$status,$retry);
    }
    if ($gmail) return $key;
    $result = json_decode($response,true);
    if (empty($result['id'])) throw new TpkEmailTransportError('RESEND_UNKNOWN_RESPONSE',true);
    return (string)$result['id'];
}

function tpk_roster_email_duties(PDO $db,int $campus,string $date,?int $teacherId=null): array {
    // No GROUP_CONCAT: a busy teacher's month can exceed MySQL's summary limit.
    $query=$db->prepare("SELECT ra.user_id AS userId,ra.assignment_date AS date,ss.name AS service,
        dt.name AS `role`,c.name AS `class` FROM roster_assignments ra
        JOIN staff_users u ON u.id=ra.user_id JOIN duty_types dt ON dt.id=ra.duty_type_id
        LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id AND ss.campus_id=u.campus_id
        LEFT JOIN classes c ON c.id=ra.class_id AND c.campus_id=u.campus_id
        WHERE u.campus_id=? AND u.is_active=1 AND u.team_status<>'INACTIVE'
        AND u.account_status='VERIFIED' AND u.access_level<>'EVENT_VOLUNTEER'
        AND ra.assignment_date>=? AND ra.assignment_date<?
        AND ra.status NOT IN ('CANCELLED','REPLACED')
        ".($teacherId===null ? "" : "AND ra.user_id=?")."
        ORDER BY ra.user_id,ra.assignment_date,ss.starts_at,dt.name,c.name,ra.id");
    $bounds=[$campus,$date,(new DateTimeImmutable($date))->modify('+1 month')->format('Y-m-d')];
    if ($teacherId!==null) $bounds[]=$teacherId;
    $query->execute($bounds);
    $teachers=[];
    foreach($query->fetchAll(PDO::FETCH_ASSOC) as $row){
        $id=(int)$row['userId'];
        unset($row['userId']);
        $teachers[$id][]=$row;
    }
    return $teachers;
}

function api_create_roster_publication_notifications(PDO $db,array $actor,string $month,string $date): array {
    $campus=(int)$actor['campus_id'];
    $teachers=tpk_roster_email_duties($db,$campus,$date);
    $monthLabel=(new DateTimeImmutable($date))->format('F Y');
    $created=0;
    $queued=0;
    foreach($teachers as $id=>$duties){
        $summary=implode('; ',array_map(static fn($d)=>implode(' · ',array_filter([
            (new DateTimeImmutable($d['date']))->format('j M'),$d['service'],$d['role'],$d['class']
        ])),$duties));
        $summary=mb_strimwidth($summary,0,260,'…');
        $version=hash('sha256',json_encode($duties,JSON_THROW_ON_ERROR));
        $saved=tpk_create_notification($db,[
            'campusId'=>$campus,'staffUserId'=>$id,'type'=>'ROSTER_PUBLISHED',
            'title'=>"Your {$monthLabel} roster is published",'body'=>"Your duties: {$summary}. Open your full roster.",
            'targetPath'=>'/account/roster?month='.$month,
            'dedupeKey'=>"ROSTER_PUBLISHED:{$campus}:{$id}:{$month}:{$version}",
            'payload'=>['monthStart'=>$date,'monthLabel'=>$monthLabel,'role'=>$summary,'service'=>'Monthly roster','duties'=>$duties],
        ]);
        if($saved['created'])$created++;
        if($saved['emailQueued']??false)$queued++;
    }
    return ['teachers'=>count($teachers),'created'=>$created,'emailsQueued'=>$queued];
}
