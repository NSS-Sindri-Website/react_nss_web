<?php
declare(strict_types=1);
// CLI-only scoped, version-preserving business-ID migration. No credentials or records are printed.
require __DIR__.'/official-ids.php';
if(PHP_SAPI!=='cli')exit(1);
function connectNss(string $env): PDO {
 $all=require __DIR__.'/gateway-config.php';$c=$all[$env];
 return new PDO('mysql:host=localhost;dbname='.$c['database'].';charset=utf8mb4',$c['user'],$c['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
}
function records(PDO $db,string $ns,bool $lock=false): array {
 $s=$db->prepare('SELECT collection_name,document_id,version,document_json,audit_at FROM nss_documents WHERE workspace=? ORDER BY collection_name,document_id'.($lock?' FOR UPDATE':''));$s->execute([$ns]);return $s->fetchAll(PDO::FETCH_ASSOC);
}
function mapped(array $r): bool {return $r['collection_name']==='certificates'||count(nssReferenceSpecs($r['collection_name'],json_decode($r['document_json'],true,512,JSON_THROW_ON_ERROR)))>0;}
function fingerprint(array $rows): string {return hash('sha256',json_encode($rows,JSON_THROW_ON_ERROR));}
function withoutIds(array $row): string {
 $data=json_decode($row['document_json'],false,512,JSON_THROW_ON_ERROR);unset($data->officialId,$data->billReference);
 return hash('sha256',json_encode([$row['collection_name'],$row['document_id'],$row['version'],$data,$row['audit_at']],JSON_THROW_ON_ERROR));
}
function validateReferences(array $rows): array {
 $seen=[];$counts=[];$missing=0;
 foreach($rows as $row){if(!mapped($row))continue;$c=$row['collection_name'];$d=json_decode($row['document_json'],true,512,JSON_THROW_ON_ERROR);$fields=$c==='certificates'?['officialId']:array_keys(nssReferenceSpecs($c,$d));foreach($fields as $field){$v=$d[$field]??null;if(!is_string($v)||!(preg_match('/^NSS-[A-Z]+-\d{4}-\d{3,}$/D',$v)||($c==='certificates'&&preg_match('~^BIT/NSS/\d{4}/(?!000)\d{3}$~D',$v)))){$missing++;continue;}if(isset($seen[$v]))throw new RuntimeException('Duplicate official reference in '.$c);$seen[$v]=true;}$counts[$c]=($counts[$c]??0)+1;}
 return ['counts'=>$counts,'missing'=>$missing,'unique'=>count($seen)];
}
$ns=$argv[1]??'';$mode=$argv[2]??'preview';if(!in_array($ns,['uat','prod'],true)||!in_array($mode,['preview','apply'],true))exit(2);
$db=connectNss($ns);
try{
 $db->beginTransaction();$before=records($db,$ns,$mode==='apply');$hash=fingerprint($before);$state=validateReferences($before);
 if($mode==='preview'){$db->rollBack();echo json_encode(['namespace'=>$ns,'state'=>$state,'fingerprint'=>$hash],JSON_PRETTY_PRINT)."\n";exit;}
 if(!hash_equals($hash,$argv[3]??''))throw new RuntimeException('Snapshot changed; preview again');
 $scope=array_values(array_filter($before,'mapped'));$original=[];foreach($scope as $r)$original[$r['collection_name'].'/'.$r['document_id']]=withoutIds($r);
 // Deterministic ordering for the first allocation. Versions and foreign keys are deliberately unchanged.
 usort($scope,function($a,$b){$x=json_decode($a['document_json'],true);$y=json_decode($b['document_json'],true);$aDate=$x['createdAt']??$x['at']??$x['date']??$x['eventDate']??$x['updatedAt']??'';$bDate=$y['createdAt']??$y['at']??$y['date']??$y['eventDate']??$y['updatedAt']??'';return [$a['collection_name'],$aDate,$a['document_id']]<=>[$b['collection_name'],$bDate,$b['document_id']];});
 $changed=0;$stmt=$db->prepare('UPDATE nss_documents SET document_json=? WHERE workspace=? AND collection_name=? AND document_id=? AND version=?');
 foreach($scope as $r){$raw=json_decode($r['document_json'],false,512,JSON_THROW_ON_ERROR);$data=(array)$raw;$next=nssAttachReferences($db,$ns,$r['collection_name'],$data,$data);$dirty=false;foreach(['officialId','billReference'] as $f)if(isset($next[$f])&&($raw->$f??null)!==$next[$f]){$raw->$f=$next[$f];$dirty=true;}if($dirty){$stmt->execute([json_encode($raw,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE),$ns,$r['collection_name'],$r['document_id'],$r['version']]);if($stmt->rowCount()!==1)throw new RuntimeException('Record changed');$changed++;}}
 $after=records($db,$ns);$result=validateReferences($after);if($result['missing']!==0)throw new RuntimeException('Missing official references');foreach(array_filter($after,'mapped') as $r){$k=$r['collection_name'].'/'.$r['document_id'];if(($original[$k]??null)!==withoutIds($r))throw new RuntimeException('Data or version changed');}
 $db->commit();echo json_encode(['namespace'=>$ns,'changed'=>$changed,'verified'=>$result],JSON_PRETTY_PRINT)."\n";
}catch(Throwable $e){if($db->inTransaction())$db->rollBack();fwrite(STDERR,'Reference backfill stopped: '.$e->getMessage()."\n");exit(1);}
