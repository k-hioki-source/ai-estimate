<?php
if (PHP_SAPI !== 'cli' && PHP_SAPI !== 'cli-server') exit;
require '/wordpress/wp-load.php';
if (strpos(home_url(),'127.0.0.1')===false) exit('local only');
require __DIR__.'/cs-draft.php';
function check_test($ok,$label){ if (!$ok) throw new Exception($label); echo "PASS ".$label."\n"; }
$uid=wp_insert_user(['user_login'=>'cs_lab','role'=>'contributor','user_pass'=>wp_generate_password()]);
define('CSWM_USER_ID',$uid);
wp_set_current_user($uid);
$initial="一行目\n二行目";
$id=wp_insert_post(['post_title'=>'CS Works 接続テスト','post_content'=>$initial,'post_author'=>$uid,'post_status'=>'draft']);
define('CSWM_DRAFT_ID',$id);
function send_test($data=null){
    $r=new WP_REST_Request($data===null?'GET':'POST','/cs-works/v1/pilot');
    $r->set_header('Content-Type','application/json');
    $r->set_body(json_encode($data));
    return rest_do_request($r);
}
wp_set_current_user(0);check_test(send_test()->get_status()===401,'anonymous');
wp_set_current_user(1);check_test(send_test()->get_status()===403,'wrong account');
wp_set_current_user($uid);
$first=send_test()->get_data();
check_test(($first['body']??'')===$initial,'read');
$save=['action'=>'save','body'=>"改訂案's \\ test",'version'=>$first['version']];
check_test(send_test(array_merge($save,['body'=>'<b>X</b>']))->get_status()===409,'reject markup');
add_option('cswm_busy_'.$id,1);
check_test(send_test($save)->get_status()===409,'lock');
delete_option('cswm_busy_'.$id);
$second=send_test($save)->get_data();
check_test($second['body']===$save['body'] && $second['previous']===$initial,'backup and update');
check_test(send_test($save)->get_status()===409,'stale update');
$restore=['action'=>'restore','version'=>$second['version']];
check_test(send_test($restore)->get_data()['body']===$initial && get_post($id)->post_status==='draft','restore draft');
wp_update_post(['ID'=>$id,'post_content'=>'外部からの変更']);
check_test(send_test()->get_data()['previous']===null && send_test($restore)->get_status()===409,'external change');
update_post_meta($id,'panels_data',['test']);
check_test(send_test()->get_status()===409,'SiteOrigin');
delete_post_meta($id,'panels_data');
wp_update_post(['ID'=>$id,'post_status'=>'publish']);
check_test(get_post_status($id)==='publish' && in_array(send_test()->get_status(),[403,409],true),'published');echo 'DONE';
