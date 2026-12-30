<?php
declare(strict_types=1);
// Install only in an isolated NSS HTTPS endpoint. Do not place config in the web root.
// PHP 8.1+ with PDO MySQL. No CORS; server-to-server requests only.
ini_set('display_errors','0');
require dirname(__DIR__,2).'/nss-private/official-ids.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
function respond(int $status, $data=null): never { http_response_code($status); echo json_encode($status===200?['ok'=>true,'data'=>$data]:['ok'=>false],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE); exit; }
function reject(int $code): never { throw new RuntimeException('Rejected',$code); }
function check(bool $test,int $code=400): void { if(!$test)reject($code); }
function q(PDO $db,string $sql,array $params=[]): PDOStatement { $st=$db->prepare($sql); $st->execute($params);return $st; }
function collection($x): string {check(is_string($x)&&preg_match('/^[A-Za-z][A-Za-z0-9_-]{0,63}$/D',$x)===1);return $x;}
function docId($x): string {check(is_string($x)&&preg_match('/^[A-Za-z0-9_-]{1,150}$/D',$x)===1);return $x;}
function row(array $r): array {return ['id'=>$r['document_id'],'updateTime'=>$r['version'],'data'=>json_decode($r['document_json'],false,512,JSON_THROW_ON_ERROR)];}
function rows(PDO $db,string $ns,string $col,int $max): array {check($max>0&&$max<=20000);$s=q($db,"SELECT document_id,version,document_json FROM nss_documents WHERE workspace=? AND collection_name=? ORDER BY document_id LIMIT ".($max+1),[$ns,$col]);$a=$s->fetchAll(PDO::FETCH_ASSOC);check(count($a)<=$max,413);return array_map('row',$a);}

/* Atomic UAT maintenance. Only signed UAT rw callers may enter; the signed app
 * verifies fresh Super Admin password reauthentication, source fingerprint and source readiness.
 * The native gateway separately requires and consumes that exact pending authorization,
 * and locks/verifies the full target business snapshot before any data writes.
 * Identity, auth, sessions, audit, system and sequence rows cannot be submitted. */
function nssUatMaintenanceCollections(): array {
 return ['assets','gallery','events','volunteers','notices','sponsors','hero','documents','banners','budgetCategories','ledger','attendance','volunteerService','approvals','certificateReservations','certificateMemberReservations','certificates','contacts','legacyMemberReview'];
}
function nssMaintenanceVersion($v): bool {return is_string($v)&&preg_match('/^[a-f0-9]{32}$/D',$v)===1;}
function nssValidateUatMaintenance(PDO $db,array $d,$wireReq): int {
 $allowed=nssUatMaintenanceCollections();sort($allowed,SORT_STRING);
 $mode=$d['operation']??null;$fingerprint=$d['fingerprint']??null;
 check(in_array($mode,['clear','sync'],true)&&is_string($fingerprint)&&preg_match('/^[a-f0-9]{64}$/D',$fingerprint)===1);
 $expected=$d['expected']??null;$writes=$d['writes']??null;
 check(is_array($expected)&&array_is_list($expected)&&count($expected)===count($allowed));
 check(is_array($writes)&&array_is_list($writes)&&count($writes)>=1&&count($writes)<=5001,413);
 check($wireReq instanceof stdClass&&isset($wireReq->data)&&$wireReq->data instanceof stdClass&&isset($wireReq->data->writes)&&is_array($wireReq->data->writes));
 $snapshot=[];$total=0;
 foreach($expected as $entry){
  check(is_array($entry)&&in_array($entry['collection']??null,$allowed,true)&&is_array($entry['records']??null)&&array_is_list($entry['records']));
  $c=$entry['collection'];check(!array_key_exists($c,$snapshot));$snapshot[$c]=[];
  $total+=count($entry['records']);check($total<=5000,413);
  foreach($entry['records'] as $record){
   check(is_array($record)&&array_is_list($record)&&count($record)===2);
   $key='id:'.docId($record[0]);check(nssMaintenanceVersion($record[1])&&!isset($snapshot[$c][$key]));
   $snapshot[$c][$key]=$record[1];
  }
  ksort($snapshot[$c],SORT_STRING);
 }
 ksort($snapshot,SORT_STRING);check(array_keys($snapshot)===$allowed);
 $seen=[];$count=0;$auth=null;
 foreach($writes as $wi=>$w){
  check(is_array($w));$c=collection($w['collection']??null);$id=docId($w['id']??null);$kind=$w['kind']??null;$version=$w['version']??null;$key='id:'.$id;
  check(!isset($seen[$c.'/'.$id]));$seen[$c.'/'.$id]=true;
  if($c==='uatMaintenanceAuth'){
   check($auth===null&&$kind==='replace'&&nssMaintenanceVersion($version)&&is_array($w['data']??null)&&$wireReq->data->writes[$wi]->data instanceof stdClass,403);
   $auth=$w;continue;
  }
  check(in_array($c,$allowed,true),403);$count++;
  if($mode==='clear')check($kind==='delete',403);
  if($kind==='create'){
   check($version===null&&!isset($snapshot[$c][$key])&&is_array($w['data']??null)&&$wireReq->data->writes[$wi]->data instanceof stdClass,409);
  }else{
   check(in_array($kind,['replace','delete'],true)&&nssMaintenanceVersion($version)&&isset($snapshot[$c][$key])&&hash_equals($snapshot[$c][$key],$version),409);
   if($kind==='replace')check(is_array($w['data']??null)&&$wireReq->data->writes[$wi]->data instanceof stdClass);
  }
 }
 check($auth!==null&&$count<=5000,403);
 if($mode==='clear')check($count===$total,409);
 // Authorization row is locked and checked before taking the business range locks. The
 // optimistic version and complete immutable challenge bind the consume to
 // the preview and prevent replay after another request consumes or changes it.
 $st=q($db,"SELECT document_json FROM nss_documents FORCE INDEX (PRIMARY) WHERE workspace='uat' AND collection_name='uatMaintenanceAuth' AND document_id=? AND version=? FOR UPDATE",[$auth['id'],$auth['version']]);
 $raw=$st->fetchColumn();check(is_string($raw),409);$before=json_decode($raw,true,512,JSON_THROW_ON_ERROR);$after=$auth['data'];$now=(int)floor(microtime(true)*1000);
 check(is_array($before)&&is_string($before['uid']??null)&&$before['uid']!==''&&hash_equals(hash('sha256',$before['uid']),$auth['id']),403);
 check(($before['status']??null)==='pending'&&!array_key_exists('consumedAt',$before)&&($before['operation']??null)===$mode&&($before['fingerprint']??null)===$fingerprint&&is_string($before['challengeId']??null)&&preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/D',$before['challengeId'])===1&&is_string($before['email']??null)&&strlen($before['email'])<=320&&filter_var($before['email'],FILTER_VALIDATE_EMAIL)!==false&&is_string($before['proofHash']??null)&&preg_match('/^[a-f0-9]{64}$/D',$before['proofHash'])===1,409);
 // Firebase authTime is seconds; issued/expiry/consume are epoch milliseconds.
 // The signed app verifies the Firebase token and the same verified email/UID;
 // here the already-issued authorization must be fresh, immutable and one-time.
 $authTime=$before['authTime']??null;$issuedAt=$before['issuedAt']??null;$expiresAt=$before['expiresAt']??null;
 check(is_int($authTime)&&$authTime>0&&$authTime<=intdiv($now+5000,1000),409);
 $authMs=$authTime*1000;
 check($now-$authMs<=120000&&is_int($issuedAt)&&$issuedAt>=$authMs&&$issuedAt<=$now+5000&&is_int($expiresAt)&&$expiresAt>$issuedAt&&$expiresAt>$now&&$expiresAt<=$authMs+120000,409);
 check(($after['status']??null)==='consumed'&&is_int($after['consumedAt']??null)&&$after['consumedAt']>=$issuedAt&&$after['consumedAt']<=$now+5000&&$after['consumedAt']<$expiresAt,409);
 $oldImmutable=$before;$newImmutable=$after;
 foreach(['status','consumedAt'] as $field){unset($oldImmutable[$field],$newImmutable[$field]);}
 ksort($oldImmutable,SORT_STRING);ksort($newImmutable,SORT_STRING);check($oldImmutable===$newImmutable,409);
 // REPEATABLE READ plus locking reads on the exact PRIMARY prefix protect
 // both rows and the empty/terminal range against concurrent inserts/deletes.
 // Sorting collections gives simultaneous maintenance requests stable lock order.
 foreach($allowed as $c){
  $rows=q($db,"SELECT document_id,version FROM nss_documents FORCE INDEX (PRIMARY) WHERE workspace='uat' AND collection_name=? ORDER BY document_id LIMIT 5001 FOR UPDATE",[$c])->fetchAll(PDO::FETCH_ASSOC);
  check(count($rows)<=5000,413);$actual=[];
  foreach($rows as $r){$actual['id:'.$r['document_id']]=$r['version'];}
  ksort($actual,SORT_STRING);check($actual===$snapshot[$c],409);
 }
 // Do not start writes using authorization that expired while waiting for locks.
 check($expiresAt>(int)floor(microtime(true)*1000),409);
 return $count;
}
$db=null;
try {
 check($_SERVER['REQUEST_METHOD']==='POST',405);
 check(empty($_SERVER['HTTP_ORIGIN']),403);
 $raw=file_get_contents('php://input',false,null,0,12*1024*1024+1);check(is_string($raw)&&strlen($raw)<=12*1024*1024,413);
 $time=$_SERVER['HTTP_X_NSS_TIME']??'';$nonce=$_SERVER['HTTP_X_NSS_NONCE']??'';$sig=$_SERVER['HTTP_X_NSS_SIGNATURE']??'';
 check(preg_match('/^[0-9]{10}$/D',$time)===1&&abs(time()-(int)$time)<=120&&preg_match('/^[a-f0-9]{32}$/D',$nonce)===1&&preg_match('/^[a-f0-9]{64}$/D',$sig)===1,403);
 $config=require dirname(__DIR__,2).'/nss-private/gateway-config.php';
 $wireReq=json_decode($raw,false,512,JSON_THROW_ON_ERROR);$req=json_decode($raw,true,512,JSON_THROW_ON_ERROR);check(is_array($req));$ns=$req['namespace']??'';$op=$req['operation']??'';$d=$req['data']??[];check(is_string($ns)&&is_string($op)&&is_array($d));
 $read=in_array($op,['get','list','whereEqual','auditPage','inventory','health'],true);
 $isUat=$ns==='uat'||preg_match('/^qa-[a-f0-9]{20}$/D',$ns)===1;
 check($isUat||$ns==='prod',403);$env=$isUat?'uat':'prod';$settings=$config[$env];$scope=null;
 foreach($settings['keys'] as $type=>$key){if(!is_string($key)||preg_match('/^[a-f0-9]{64}$/Di',$key)!==1)continue;if(hash_equals(hash_hmac('sha256',$time."\n".$nonce."\n".$raw,hex2bin($key)),$sig)){$scope=$type;break;}}
 check($scope==='rw'||($scope==='ro'&&$read),403);
 if($op==='uatMaintenanceCommit')check($ns==='uat'&&$scope==='rw',403);
 // Prod read-only key connects as a separate SELECT-only DB user where configured.
 $conn=($scope==='ro'&&isset($settings['readonly']))?$settings['readonly']:$settings;
 $db=new PDO('mysql:host=localhost;dbname='.$settings['database'].';charset=utf8mb4',$conn['user'],$conn['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
 // Replay protection for mutating requests; reads are signed but never mutate the database.
 if(!$read){if($op==='uatMaintenanceCommit')$db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');$db->beginTransaction();q($db,'DELETE FROM nss_request_nonce WHERE expires_at < ?',[time()]);try{q($db,'INSERT INTO nss_request_nonce(nonce,expires_at) VALUES(?,?)',[$nonce,(int)$time+180]);}catch(PDOException $e){if($e->getCode()==='23000')reject(409);throw $e;}}
 if($op==='health'){ $health=['database'=>$env,'backend'=>'mysql','schema'=>1];if($ns==='uat')$health['uatMaintenanceVersion']=2;respond(200,$health);}
 if($op==='inventory'){ $a=q($db,'SELECT collection_name,COUNT(*) AS documents,COALESCE(SUM(OCTET_LENGTH(document_json)),0) AS bytes FROM nss_documents WHERE workspace=? GROUP BY collection_name ORDER BY collection_name',[$ns])->fetchAll(PDO::FETCH_ASSOC);respond(200,$a);}
 if($op==='get'){ $r=q($db,'SELECT document_id,version,document_json FROM nss_documents WHERE workspace=? AND collection_name=? AND document_id=?',[$ns,collection($d['collection']??null),docId($d['id']??null)])->fetch(PDO::FETCH_ASSOC);respond(200,$r?row($r):null);}
 if($op==='list')respond(200,rows($db,$ns,collection($d['collection']??null),(int)($d['max']??3000)));
 if($op==='whereEqual'){ $col=collection($d['collection']??null);$field=collection($d['field']??null);$max=(int)($d['max']??3000);check($max>0&&$max<=20000);$wire=json_encode($d['equals']??null,JSON_THROW_ON_ERROR);$path='$."'.$field.'"';
  // JSON comparison is strict at the application layer, including null vs absent.
  $found=[];foreach(rows($db,$ns,$col,20000) as $r){$a=(array)$r['data'];if(array_key_exists($field,$a)&&json_encode($a[$field],JSON_THROW_ON_ERROR)===$wire)$found[]=$r;check(count($found)<=$max,413);}respond(200,$found);}
 if($op==='auditPage'){ $size=(int)($d['size']??20);check(in_array($size,[20,50,100],true));$actor=(string)($d['actor']??'');$from=(string)($d['from']??'');$to=(string)($d['to']??'');$cursor=$d['cursor']??null;$params=[$ns,'audit'];$sql='SELECT document_id,version,document_json,audit_at FROM nss_documents WHERE workspace=? AND collection_name=? AND audit_at IS NOT NULL';
  if($from!==''){$sql.=' AND audit_at >= ?';$params[]=$from;}if($to!==''){$sql.=' AND audit_at < ?';$params[]=$to;}if($cursor){check(is_array($cursor)&&is_string($cursor['at']??null));$sql.=' AND (audit_at < ? OR (audit_at = ? AND document_id < ?))';array_push($params,$cursor['at'],$cursor['at'],docId($cursor['id']??null));}
  if($actor!==''){$sql.=" AND (LOWER(JSON_UNQUOTE(JSON_EXTRACT(document_json,'$.name'))) LIKE ? ESCAPE '!' OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(document_json,'$.uid'))) LIKE ? ESCAPE '!')";$pattern='%'.str_replace(['!','%','_'],['!!','!%','!_'],$actor).'%';array_push($params,$pattern,$pattern);}
  $a=q($db,$sql.' ORDER BY audit_at DESC,document_id DESC LIMIT '.($size+1),$params)->fetchAll(PDO::FETCH_ASSOC);$more=count($a)>$size;$a=array_slice($a,0,$size);$last=end($a);$out=[];foreach($a as $r){$item=(array)row($r)['data'];$item['id']=$r['document_id'];$out[]=$item;}respond(200,['rows'=>$out,'nextCursor'=>$more?['id'=>$last['document_id'],'at'=>$last['audit_at']]:null,'scanned'=>count($a)]);}
 if($op==='commit'||$op==='uatMaintenanceCommit'){ $maintenance=$op==='uatMaintenanceCommit';$writes=$d['writes']??null;$businessWrites=null;
  if($maintenance)$businessWrites=nssValidateUatMaintenance($db,$d,$wireReq);else check(is_array($writes)&&count($writes)>0&&count($writes)<=450);$results=[];$seen=[];
  foreach($writes as $wi=>$w){check(is_array($w));$c=collection($w['collection']??null);$id=docId($w['id']??null);$kind=$w['kind']??'';$version=$w['version']??null;check(!isset($seen[$c.'/'.$id]));$seen[$c.'/'.$id]=true;$v=bin2hex(random_bytes(16));
   if($kind==='delete'){check(is_string($version)||str_starts_with($ns,'qa-'),409);$st=$version===null?q($db,'DELETE FROM nss_documents WHERE workspace=? AND collection_name=? AND document_id=?',[$ns,$c,$id]):q($db,'DELETE FROM nss_documents WHERE workspace=? AND collection_name=? AND document_id=? AND version=?',[$ns,$c,$id,$version]);check($version===null||$st->rowCount()===1,409);}
   else{check(in_array($kind,['create','replace'],true)&&is_array($w['data']??null));$data=$w['data'];$old=null;if($kind==='replace'){$prior=q($db,'SELECT document_json FROM nss_documents WHERE workspace=? AND collection_name=? AND document_id=? AND version=? FOR UPDATE',[$ns,$c,$id,$version])->fetchColumn();check($prior!==false,409);$old=json_decode($prior,true,512,JSON_THROW_ON_ERROR);} $withIds=nssAttachReferences($db,$ns,$c,$data,$old);$wireData=$wireReq->data->writes[$wi]->data;unset($wireData->officialId,$wireData->billReference);foreach(['officialId','billReference'] as $field){if(isset($withIds[$field]))$wireData->$field=$withIds[$field];}$data=$withIds;$json=json_encode($wireData,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);check(strlen($json)<=1024*1024,413);$at=$c==='audit'&&is_string($data['at']??null)?$data['at']:null;
    if($kind==='create'){try{q($db,'INSERT INTO nss_documents(workspace,collection_name,document_id,version,document_json,audit_at) VALUES(?,?,?,?,?,?)',[$ns,$c,$id,$v,$json,$at]);}catch(PDOException $e){if($e->getCode()==='23000')reject(409);throw $e;}}
    else{check(is_string($version),409);$st=q($db,'UPDATE nss_documents SET version=?,document_json=?,audit_at=? WHERE workspace=? AND collection_name=? AND document_id=? AND version=?',[$v,$json,$at,$ns,$c,$id,$version]);check($st->rowCount()===1,409);}}
   $results[]=['updateTime'=>$v];}
  $db->commit();$receipt=['writeResults'=>$results];if($maintenance){$receipt['maintenanceVerified']=true;$receipt['businessWrites']=$businessWrites;}respond(200,$receipt);}
 reject(400);
} catch(Throwable $e){if($db instanceof PDO&&$db->inTransaction())$db->rollBack();$code=$e instanceof PDOException?503:$e->getCode();respond(in_array($code,[400,403,405,409,413],true)?$code:503);}
