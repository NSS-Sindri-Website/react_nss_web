<?php
declare(strict_types=1);
// Run only against source file, never the deployed HTTP endpoint. No database,
// network, or live data: PDO is a deterministic double; the extracted helpers
// perform the same validation as the candidate. This is NOT an InnoDB lock test.
if(PHP_SAPI!=='cli'||($argc??0)!==2)throw new RuntimeException('Usage: php maintenance-fixtures.php /path/to/candidate/gateway.php');
$source=file_get_contents($argv[1]);$start=strpos($source,'function reject(');$end=strpos($source,"\n\$db=null;");
if($start===false||$end===false||$end<=$start)throw new RuntimeException('Gateway source markers absent');
eval(substr($source,$start,$end-$start)); // declarations only; no gateway entry point
class NssFixtureStatement extends PDOStatement {
 public function __construct(private NssFixturePDO $owner,private string $sql){}
 private array $params=[];
 public function execute(?array $params=null): bool {$this->params=$params??[];return true;}
 public function fetchColumn(int $column=0): mixed {
  if(!str_contains($this->sql,"collection_name='uatMaintenanceAuth'")||!str_contains($this->sql,'FOR UPDATE')||count($this->params)!==2)throw new RuntimeException('Unexpected challenge query');
  $this->owner->locks[]='auth';
  return $this->params===[$this->owner->authId,$this->owner->authVersion]?json_encode($this->owner->authData,JSON_THROW_ON_ERROR):false;
 }
 public function fetchAll(int $mode=PDO::FETCH_DEFAULT,mixed ...$args): array {
  if(!str_contains($this->sql,"workspace='uat' AND collection_name=? ORDER BY document_id LIMIT 5001 FOR UPDATE")||!str_contains($this->sql,'FORCE INDEX (PRIMARY)')||count($this->params)!==1)throw new RuntimeException('Unexpected snapshot query');
  $collection=$this->params[0];$this->owner->locks[]=$collection;if(count($this->owner->locks)===20&&$this->owner->delayFinalLockMicros>0)usleep($this->owner->delayFinalLockMicros);$rows=[];
  foreach($this->owner->rows[$collection]??[] as $id=>$version)$rows[]=['document_id'=>(string)$id,'version'=>$version];
  return $rows;
 }
}
class NssFixturePDO extends PDO {
 public array $locks=[];
 public int $delayFinalLockMicros=0;
 public function __construct(public array $rows,public string $authId,public string $authVersion,public array $authData){}
 public function prepare(string $query,array $options=[]): PDOStatement|false{return new NssFixtureStatement($this,$query);}
}
function fixture(string $mode='sync',int $rows=2): array {
 $now=(int)floor(microtime(true)*1000);$uid='synthetic-super-admin';$fingerprint=str_repeat('f',64);$version=str_repeat('a',32);$authId=hash('sha256',$uid);$authVersion=str_repeat('b',32);
 $authTime=intdiv($now-3000,1000);
 $auth=['uid'=>$uid,'status'=>'pending','operation'=>$mode,'fingerprint'=>$fingerprint,'challengeId'=>'12345678-1234-1234-1234-123456789abc','email'=>'fixture@example.invalid','authTime'=>$authTime,'issuedAt'=>$now-1000,'expiresAt'=>$authTime*1000+120000,'proofHash'=>str_repeat('c',64)];
 $rowsBy=['volunteers'=>[]];
 for($i=0;$i<$rows;$i++)$rowsBy['volunteers']['row-'.$i]=$version;
 $expected=[];foreach(nssUatMaintenanceCollections() as $col){$records=[];foreach($rowsBy[$col]??[] as $id=>$v)$records[]=[$id,$v];$expected[]=['collection'=>$col,'records'=>$records];}
 $writes=[];if($mode==='clear')foreach($rowsBy['volunteers'] as $id=>$v)$writes[]=['collection'=>'volunteers','id'=>$id,'kind'=>'delete','version'=>$v];
 $writes[]=['collection'=>'uatMaintenanceAuth','id'=>$authId,'kind'=>'replace','version'=>$authVersion,'data'=>array_merge($auth,['status'=>'consumed','consumedAt'=>$now])];
 return [new NssFixturePDO($rowsBy,$authId,$authVersion,$auth),['operation'=>$mode,'fingerprint'=>$fingerprint,'expected'=>$expected,'writes'=>$writes]];
}
function executeFixture(PDO $db,array $d): int{return nssValidateUatMaintenance($db,$d,json_decode(json_encode(['data'=>$d],JSON_THROW_ON_ERROR),false,512,JSON_THROW_ON_ERROR));}
function assertResult(string $name,callable $run,int $expect=0):void {
 try{$actual=$run();if($expect!==0)throw new LogicException("Expected $expect rejection; accepted $actual");}
 catch(RuntimeException $e){if($expect===0||$e->getCode()!==$expect)throw new RuntimeException("FAIL $name: ".$e->getMessage().' code '.$e->getCode(),0,$e);}
 echo "PASS $name\n";
}
assertResult('sync no-op verifies all target ranges and consumes authorization fixture',function(){[$db,$d]=fixture();if(executeFixture($db,$d)!==0||count($db->locks)!==20||$db->locks[0]!=='auth')throw new LogicException('invalid result');return 0;});
assertResult('clear complete deletes',function(){[$db,$d]=fixture('clear');if(executeFixture($db,$d)!==2)throw new LogicException('wrong count');return 0;});
assertResult('clear over ordinary 450 cap',function(){[$db,$d]=fixture('clear',501);if(executeFixture($db,$d)!==501)throw new LogicException('wrong count');return 0;});
assertResult('clear incomplete writes rejected',function(){[$db,$d]=fixture('clear');array_shift($d['writes']);return executeFixture($db,$d);},409);
assertResult('clear create rejected',function(){[$db,$d]=fixture('clear');$d['writes'][0]=['collection'=>'volunteers','id'=>'new','kind'=>'create','version'=>null,'data'=>['name'=>'fixture']];return executeFixture($db,$d);},403);
assertResult('sync valid create and replace',function(){[$db,$d]=fixture();$d['writes'][]=['collection'=>'volunteers','id'=>'new','kind'=>'create','version'=>null,'data'=>['name'=>'fixture']];$d['writes'][]=['collection'=>'volunteers','id'=>'row-0','kind'=>'replace','version'=>str_repeat('a',32),'data'=>['name'=>'fixture2']];if(executeFixture($db,$d)!==2)throw new LogicException('wrong count');return 0;});
assertResult('sync rejects create over existing target',function(){[$db,$d]=fixture();$d['writes'][]=['collection'=>'volunteers','id'=>'row-0','kind'=>'create','version'=>null,'data'=>['name'=>'fixture']];return executeFixture($db,$d);},409);
assertResult('extra target row rejected',function(){[$db,$d]=fixture();$db->rows['volunteers']['extra']=str_repeat('a',32);return executeFixture($db,$d);},409);
assertResult('missing target row rejected',function(){[$db,$d]=fixture();unset($db->rows['volunteers']['row-0']);return executeFixture($db,$d);},409);
assertResult('changed target version rejected',function(){[$db,$d]=fixture();$db->rows['volunteers']['row-0']=str_repeat('d',32);return executeFixture($db,$d);},409);
assertResult('extra row in expected empty range rejected',function(){[$db,$d]=fixture();$db->rows['gallery']['extra']=str_repeat('a',32);return executeFixture($db,$d);},409);
assertResult('excluded system collection rejected',function(){[$db,$d]=fixture();$d['writes'][]=['collection'=>'system','id'=>'legacyMigration','kind'=>'create','version'=>null,'data'=>['marker'=>true]];return executeFixture($db,$d);},403);
assertResult('excluded sequence collection rejected',function(){[$db,$d]=fixture();$d['writes'][]=['collection'=>'officialSequence','id'=>'VOL-2026','kind'=>'create','version'=>null,'data'=>['next'=>0]];return executeFixture($db,$d);},403);
assertResult('excluded auth collection rejected',function(){[$db,$d]=fixture();$d['writes'][]=['collection'=>'users','id'=>'attacker','kind'=>'create','version'=>null,'data'=>['roles'=>['super_admin']]];return executeFixture($db,$d);},403);
assertResult('expired challenge rejected',function(){[$db,$d]=fixture();$db->authData['expiresAt']=0;return executeFixture($db,$d);},409);
assertResult('missing auth-time rejected',function(){[$db,$d]=fixture();unset($db->authData['authTime']);return executeFixture($db,$d);},409);
assertResult('stale auth-time rejected',function(){[$db,$d]=fixture();$db->authData['authTime']-=121;return executeFixture($db,$d);},409);
assertResult('future auth-time rejected',function(){[$db,$d]=fixture();$db->authData['authTime']+=60;return executeFixture($db,$d);},409);
assertResult('issued before authentication rejected',function(){[$db,$d]=fixture();$db->authData['issuedAt']=$db->authData['authTime']*1000-1;return executeFixture($db,$d);},409);
assertResult('expiry exceeding freshness rejected',function(){[$db,$d]=fixture();$db->authData['expiresAt']=$db->authData['authTime']*1000+120001;return executeFixture($db,$d);},409);
assertResult('pending challenge already marked consumed rejected',function(){[$db,$d]=fixture();$db->authData['consumedAt']=$db->authData['issuedAt']+1;return executeFixture($db,$d);},409);
assertResult('nonfresh consume time rejected',function(){[$db,$d]=fixture();$d['writes'][0]['data']['consumedAt']=$db->authData['issuedAt']-1;return executeFixture($db,$d);},409);
assertResult('wrong challenge version rejected',function(){[$db,$d]=fixture();$d['writes'][0]['version']=str_repeat('d',32);return executeFixture($db,$d);},409);
assertResult('replayed challenge rejected',function(){[$db,$d]=fixture();$db->authData['status']='consumed';return executeFixture($db,$d);},409);
assertResult('challenge operation changed rejected',function(){[$db,$d]=fixture();$db->authData['operation']='clear';return executeFixture($db,$d);},409);
assertResult('challenge fingerprint changed rejected',function(){[$db,$d]=fixture();$db->authData['fingerprint']=str_repeat('d',64);return executeFixture($db,$d);},409);
assertResult('immutable email changed rejected',function(){[$db,$d]=fixture();$d['writes'][0]['data']['email']='changed@example.invalid';return executeFixture($db,$d);},409);
assertResult('wrong UID hash rejected',function(){[$db,$d]=fixture();$db->authData['uid']='different-uid';return executeFixture($db,$d);},403);
assertResult('proof hash changed rejected',function(){[$db,$d]=fixture();$d['writes'][0]['data']['proofHash']=str_repeat('d',64);return executeFixture($db,$d);},409);
assertResult('missing or malformed proof hash rejected',function(){[$db,$d]=fixture();$db->authData['proofHash']='invalid';return executeFixture($db,$d);},409);
assertResult('retired email challenge collection rejected',function(){[$db,$d]=fixture();$d['writes'][]=['collection'=>'uatMaintenanceOtp','id'=>'legacy','kind'=>'create','version'=>null,'data'=>['status'=>'pending']];return executeFixture($db,$d);},403);
assertResult('duplicate challenge write rejected',function(){[$db,$d]=fixture();$d['writes'][]=$d['writes'][0];return executeFixture($db,$d);},400);
assertResult('snapshot collection missing rejected',function(){[$db,$d]=fixture();array_pop($d['expected']);return executeFixture($db,$d);},400);
assertResult('snapshot row cap rejected',function(){[$db,$d]=fixture('sync',5001);return executeFixture($db,$d);},413);
assertResult('maintenance writes cap rejected',function(){[$db,$d]=fixture('clear',5001);return executeFixture($db,$d);},413);
assertResult('authorization expires while target range locks finish',function(){[$db,$d]=fixture();$expiry=(int)floor(microtime(true)*1000)+800;$db->authData['expiresAt']=$expiry;$d['writes'][0]['data']['expiresAt']=$expiry;$db->delayFinalLockMicros=900000;try{return executeFixture($db,$d);}catch(RuntimeException $e){if(count($db->locks)!==20)throw new LogicException('Expected complete lock scan before expiry');throw $e;}},409);
echo "36 synthetic maintenance validator fixtures passed. No actual SQL/HTTP, no credentials.\n";
