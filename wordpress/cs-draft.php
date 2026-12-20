<?php
/**
 * Plugin Name: CS Works Draft Pilot
 * Version: 0.1.0
 * Description: 専用の検証用下書き1件のテキスト更新と一世代の復元。設定は手順書参照。
 */
defined('ABSPATH') || exit;

function cswm_allowed() {
    if (!defined('CSWM_DRAFT_ID') || !defined('CSWM_USER_ID')) return false;
    $id = (int) CSWM_DRAFT_ID;
    return $id > 0 && get_current_user_id() === (int) CSWM_USER_ID
        && current_user_can('edit_post', $id) && !current_user_can('publish_posts')
        && !current_user_can('edit_others_posts');
}
function cswm_safe($value) {
    return is_string($value) && trim($value) !== '' && strlen($value) <= 10000
        && !preg_match('/[<>\[\]\x00\r]/', $value) && wp_check_invalid_utf8($value) === $value;
}
function cswm_read($id) {
    clean_post_cache($id);
    $p = get_post($id);
    if (!$p || $p->post_type !== 'post' || $p->post_status !== 'draft'
        || $p->post_title !== 'CS Works 接続テスト' || $p->post_password !== ''
        || (int)$p->post_author !== get_current_user_id()
        || metadata_exists('post',$id,'panels_data') || !cswm_safe($p->post_content)) return null;
    return $p->post_content;
}
function cswm_version($id,$body) {
    return hash('sha256', $id . ':' . $body);
}
function cswm_run($request) {
    $id = (int) CSWM_DRAFT_ID;
    $key = 'cswm_previous_' . $id;
    $lock = 'cswm_busy_' . $id;
    $fail = new WP_Error('conflict','対象または原稿を再確認してください。',array('status'=>409));
    $write = $request->get_method() === 'POST';
    if ($write && !add_option($lock,time(),'',false)) return $fail;
    try {
        $body = cswm_read($id);
        if ($body === null) return $fail;
        $previous = get_option($key);
        if ($write) {
            $args = $request->get_json_params();
            if (($args['version'] ?? '') !== cswm_version($id,$body)) return $fail;
            $op = $args['action'] ?? '';
            if ($op === 'restore' && ($previous['after'] ?? null) === $body) {
                $next = $previous['before'];
            } elseif ($op === 'save') {
                $next = $args['body'] ?? null;
            } else return $fail;
            if (!cswm_safe($next) || $next === $body) return $fail;
            $snapshot = array('before'=>$body, 'after'=>$next, 'at'=>gmdate('c'));
            update_option($key,$snapshot,false);
            if (get_option($key) !== $snapshot || cswm_read($id) !== $body) return $fail;
            $result = wp_update_post(wp_slash(array('ID'=>$id,'post_content'=>$next)),true);
            $actual = cswm_read($id);
            if (is_wp_error($result) || $actual !== $next) {
                if ($actual === $body) {
                    if ($previous === false) delete_option($key);
                    else update_option($key,$previous,false);
                }
                return new WP_Error('verification','更新結果を再確認してください。',array('status'=>500));
            }
            $body = $actual;
            $previous = $snapshot;
        }
        $response = new WP_REST_Response(array('id'=>$id,'body'=>$body,'version'=>cswm_version($id,$body),
            'previous'=>($previous['after'] ?? null) === $body ? $previous['before'] : null));
        $response->header('Cache-Control','private, no-store');
        return $response;
    } finally {
        if ($write) delete_option($lock);
    }
}
add_action('rest_api_init',function(){
    register_rest_route('cs-works/v1','/pilot',array('methods'=>'GET,POST',
        'permission_callback'=>'cswm_allowed','callback'=>'cswm_run'));
});
