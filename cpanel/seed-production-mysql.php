<?php
declare(strict_types=1);
// One-time business copy from UAT into a verified empty production DB. No secrets printed.
if(PHP_SAPI!=='cli')exit(1);
require __DIR__.'/official-ids.php';
function conn(string $n):PDO{$c=(require __DIR__.'/gateway-config.php')[$n];return new PDO('mysql:host=localhost;dbname='.$c['database'].';charset=utf8mb4',$c['user'],$c['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);}
function rows(PDO $db,string $ns,bool $lock):array{$s=$db->prepare('SELECT collection_name,document_id,version,document_json,audit_at FROM nss_documents WHERE workspace=? ORDER BY collection_name,document_id'.($lock?' FOR UPDATE':''));$s->execute([$ns]);return $s->fetchAll(PDO::FETCH_ASSOC);}
function checkCutover(bool $ok,string $message):void{if(!$ok)throw new RuntimeException($message);}
function h(array $rows):string{return hash('sha256',json_encode($rows,JSON_THROW_ON_ERROR));}
$source=conn('uat');$target=conn('prod');$apply=($argv[1]??'')==='apply';
try{
 $source->beginTransaction();$target->beginTransaction();$s=rows($source,'uat',$apply);$t=rows($target,'prod',$apply);checkCutover(count($t)===0,'Production already contains rows; refusing overwrite');
 $allowed=['assets','gallery','events','volunteers','notices','sponsors','hero','documents','banners','budgetCategories','ledger','attendance','volunteerService','approvals','certificateReservations','certificateMemberReservations','certificates','contacts','legacyMemberReview','officialSequence'];
 $system=['legacyMigration','legacyContactsMigration','serviceHours'];$markers=[];$copy=[];$counts=[];$seen=[];
 foreach($s as $r){$c=$r['collection_name'];$d=json_decode($r['document_json'],true,512,JSON_THROW_ON_ERROR);if($c==='system')$markers[$r['document_id']]=$d;if(!in_array($c,$allowed,true)&&!($c==='system'&&in_array($r['document_id'],$system,true)))continue;
  $fields=$c==='certificates'?['officialId']:array_keys(nssReferenceSpecs($c,$d));foreach($fields as $f){$id=$d[$f]??'';checkCutover(is_string($id)&&(preg_match('/^NSS-[A-Z]+-\d{4}-\d{3,}$/D',$id)===1||($c==='certificates'&&preg_match('~^BIT/NSS/\d{4}/(?!000)\d{3}$~D',$id)===1))&&!isset($seen[$id]),'Missing or duplicate reference in '.$c);$seen[$id]=true;}
  $copy[]=$r;$counts[$c]=($counts[$c]??0)+1;
 }
 checkCutover(($markers['legacyMigration']['complete']??false)===true,'Legacy migration incomplete');checkCutover(($markers['legacyContactsMigration']['complete']??false)===true&&($markers['legacyContactsMigration']['unreadableRecords']??-1)===0,'Contact migration incomplete');
 checkCutover(($counts['volunteers']??0)>0&&($counts['events']??0)>0&&($counts['assets']??0)>0,'Required records missing');
 $fingerprint=h($copy);if(!$apply){$source->rollBack();$target->rollBack();echo json_encode(['records'=>array_sum($counts),'counts'=>$counts,'fingerprint'=>$fingerprint],JSON_PRETTY_PRINT).PHP_EOL;exit;}
 checkCutover(hash_equals($fingerprint,$argv[2]??''),'Snapshot changed; preview again');
 $ins=$target->prepare('INSERT INTO nss_documents(workspace,collection_name,document_id,version,document_json,audit_at) VALUES(?,?,?,?,?,?)');
 foreach($copy as $r)$ins->execute(['prod',$r['collection_name'],$r['document_id'],$r['version'],$r['document_json'],$r['audit_at']]);
 $actual=rows($target,'prod',false);checkCutover(hash_equals($fingerprint,h($actual)),'Destination verification failed');
 $ins->execute(['prod','system','productionReady',bin2hex(random_bytes(16)),json_encode(['ready'=>true,'source'=>'uat','verifiedAt'=>gmdate('c'),'businessCollections'=>$allowed,'fingerprint'=>$fingerprint],JSON_THROW_ON_ERROR),null]);
 $target->commit();$source->rollBack();echo json_encode(['verified'=>true,'records'=>array_sum($counts),'counts'=>$counts,'fingerprint'=>$fingerprint],JSON_PRETTY_PRINT).PHP_EOL;
}catch(Throwable $e){if($source->inTransaction())$source->rollBack();if($target->inTransaction())$target->rollBack();fwrite(STDERR,'Production copy stopped: '.$e->getMessage().PHP_EOL);exit(1);}
