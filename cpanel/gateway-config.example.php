<?php
// Example only. Copy OUTSIDE public_html; never commit the real file.
return [
 'uat'=>['database'=>'nssbitsindri_uat','user'=>'nss_uat_app','password'=>'REPLACE','keys'=>['rw'=>'REPLACE_WITH_64_HEX']],
 'prod'=>['database'=>'nssbitsindri_prod','user'=>'nss_prod_app','password'=>'REPLACE','keys'=>['rw'=>'REPLACE_WITH_64_HEX','ro'=>'REPLACE_WITH_DISTINCT_64_HEX'],'readonly'=>['user'=>'nss_prod_read','password'=>'REPLACE']]
];
