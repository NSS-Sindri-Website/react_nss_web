<?php
declare(strict_types=1);
// Internal immutable business references. Existing storage keys remain unchanged.
function nssReferenceSpecs(string $collection, array $data, bool $new=false): array {
 $map=['volunteers'=>['VOL',3],'events'=>['EVT',3],'attendance'=>['ATT',5],'approvals'=>['APR',5],'ledger'=>[($data['kind']??'')==='income'?'INC':'EXP',5],'documents'=>['DOC',3],'gallery'=>['GAL',3],'contacts'=>['CON',3],'sponsors'=>['SPN',3],'audit'=>['AUD',5],'assets'=>['AST',5],'notices'=>['NTC',3],'hero'=>['HRO',3],'banners'=>['BNR',3],'budgetCategories'=>['CAT',3],'volunteerService'=>['VSR',3],'legacyMemberReview'=>['REV',5]];
 if($collection==='certificates')return [];
 if(!isset($map[$collection]))return [];
 if($collection==='volunteers'){$year=(int)($data['batch']??0);if($year<1900||$year>2200)throw new RuntimeException('Invalid volunteer batch for reference',409);}
 else{$year=(int)(new DateTimeImmutable('now',new DateTimeZone('Asia/Kolkata')))->format('Y');if(!$new)foreach(['createdAt','at','issuedAt','date','eventDate','updatedAt'] as $k){$v=$data[$k]??null;if(is_string($v)&&preg_match('/^(19|20|21|22)\d{2}-\d{2}-\d{2}/D',$v)){$year=(int)substr($v,0,4);break;}}}
 [$prefix,$width]=$map[$collection];$out=['officialId'=>[$prefix,$width,$year]];
 if($collection==='approvals'&&($data['kind']??'')==='bill')$out['billReference']=['BIL',5,$year];
 return $out;
}
function nssAllocateReference(PDO $db,string $workspace,string $prefix,int $width,int $year): string {
 $key=$prefix.'-'.$year;
 $s=$db->prepare("INSERT INTO nss_documents(workspace,collection_name,document_id,version,document_json) VALUES(?,'officialSequence',?,?,'{\"next\":0}') ON DUPLICATE KEY UPDATE document_id=document_id");
 $s->execute([$workspace,$key,bin2hex(random_bytes(16))]);
 $s=$db->prepare("SELECT document_json FROM nss_documents WHERE workspace=? AND collection_name='officialSequence' AND document_id=? FOR UPDATE");$s->execute([$workspace,$key]);$n=(int)(json_decode($s->fetchColumn(),true,512,JSON_THROW_ON_ERROR)['next']??0)+1;
 if($n>999999999)throw new RuntimeException('Reference sequence exhausted',409);
 $s=$db->prepare("UPDATE nss_documents SET document_json=?,version=? WHERE workspace=? AND collection_name='officialSequence' AND document_id=?");$s->execute([json_encode(['next'=>$n],JSON_THROW_ON_ERROR),bin2hex(random_bytes(16)),$workspace,$key]);
 return 'NSS-'.$prefix.'-'.$year.'-'.str_pad((string)$n,$width,'0',STR_PAD_LEFT);
}
function nssAttachReferences(PDO $db,string $workspace,string $collection,array $data,?array $existing=null): array {
 // Ignore proposed client references; only the stored record or server allocator is authoritative.
 unset($data['officialId'],$data['billReference']);
 foreach(nssReferenceSpecs($collection,$data,$existing===null) as $field=>[$prefix,$width,$year]){
  if(is_string($existing[$field]??null)&&preg_match('/^NSS-[A-Z]+-\d{4}-\d{3,}$/D',$existing[$field]))$data[$field]=$existing[$field];
  else $data[$field]=nssAllocateReference($db,$workspace,$prefix,$width,$year);
 }
 if($collection==='certificates'&&isset($data['certificateId']))$data['officialId']=$data['certificateId'];
 return $data;
}
