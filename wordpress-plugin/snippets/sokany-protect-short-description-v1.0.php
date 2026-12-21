/**
 * Snippet Name: SOKANY Protect Short Description v1.0
 * Description: يمنع تفريغ short_description / post_excerpt عند تحديث المنتج عبر Woo REST أو تكاملات (ARP/ERP)، مع لوج لمن حاول يمسح.
 *
 * Code Snippets:
 * - Do NOT paste a <?php opening tag
 * - Run snippet: Everywhere
 * - Activate
 * - امسح الكاش
 *
 * السلوك:
 * - لو التحديث جاي من REST/API ويحاول يفضي الوصف القصير والنص القديم موجود → يُسترجع القديم ويُسجَّل لوج.
 * - المسح اليدوي من شاشة تعديل المنتج في الأدمن مسموح (مش طلب REST).
 * - Meta اختيارية: _sokany_allow_clear_short_description = yes تسمح بالمسح حتى من API لمنتج معيّن.
 *
 * Source: wordpress-plugin/snippets/sokany-protect-short-description-v1.0.php
 * Site: sokany-eg.com
 */

if (!defined('ABSPATH')) {
    exit;
}

const SOKANY_PSD_META_ALLOW_CLEAR = '_sokany_allow_clear_short_description';
const SOKANY_PSD_LOG_OPTION = 'sokany_psd_block_log';
const SOKANY_PSD_LOG_MAX = 40;

/**
 * هل الطلب الحالي Woo/WP REST تحديث منتجات؟
 */
function sokany_psd_is_rest_product_write(): bool {
    if (defined('REST_REQUEST') && REST_REQUEST) {
        return true;
    }
    $uri = isset($_SERVER['REQUEST_URI']) ? (string) $_SERVER['REQUEST_URI'] : '';
    if ($uri === '') {
        return false;
    }
    return (bool) preg_match('#/wp-json/(wc|wc-admin)/v[0-9]+/products#i', $uri);
}

function sokany_psd_normalize_excerpt(string $html): string {
    $text = wp_strip_all_tags($html);
    $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    return trim(preg_replace('/\s+/u', ' ', $text) ?: '');
}

function sokany_psd_allow_clear_for_product(int $product_id): bool {
    if ($product_id <= 0) {
        return false;
    }
    $flag = strtolower(trim((string) get_post_meta($product_id, SOKANY_PSD_META_ALLOW_CLEAR, true)));
    return in_array($flag, ['1', 'yes', 'true', 'on'], true);
}

function sokany_psd_log_block(int $product_id, string $kept_excerpt): void {
    $entry = [
        'at' => gmdate('c'),
        'product_id' => $product_id,
        'kept_len' => strlen(sokany_psd_normalize_excerpt($kept_excerpt)),
        'uri' => isset($_SERVER['REQUEST_URI']) ? substr((string) $_SERVER['REQUEST_URI'], 0, 240) : '',
        'method' => isset($_SERVER['REQUEST_METHOD']) ? (string) $_SERVER['REQUEST_METHOD'] : '',
        'ua' => isset($_SERVER['HTTP_USER_AGENT']) ? substr((string) $_SERVER['HTTP_USER_AGENT'], 0, 180) : '',
        'user_id' => function_exists('get_current_user_id') ? (int) get_current_user_id() : 0,
    ];

    $log = get_option(SOKANY_PSD_LOG_OPTION, []);
    if (!is_array($log)) {
        $log = [];
    }
    array_unshift($log, $entry);
    $log = array_slice($log, 0, SOKANY_PSD_LOG_MAX);
    update_option(SOKANY_PSD_LOG_OPTION, $log, false);

    if (defined('WP_DEBUG') && WP_DEBUG) {
        error_log(
            sprintf(
                '[sokany-psd] blocked empty short_description on product %d via %s %s',
                $product_id,
                $entry['method'],
                $entry['uri']
            )
        );
    }
}

/**
 * استرجع الوصف القصير القديم لو التحديث بيحاول يمسحه من API.
 *
 * @param WC_Product $product
 */
function sokany_psd_restore_if_cleared_via_api($product): void {
    if (!is_object($product) || !method_exists($product, 'get_id')) {
        return;
    }

    $product_id = (int) $product->get_id();
    if ($product_id <= 0) {
        return;
    }

    // المسح اليدوي من الأدمن (مش REST) مسموح.
    if (!sokany_psd_is_rest_product_write()) {
        return;
    }

    if (sokany_psd_allow_clear_for_product($product_id)) {
        return;
    }

    $new_raw = method_exists($product, 'get_short_description')
        ? (string) $product->get_short_description('edit')
        : '';
    $new_norm = sokany_psd_normalize_excerpt($new_raw);
    if ($new_norm !== '') {
        return;
    }

    $old_post = get_post($product_id);
    if (!$old_post || $old_post->post_type !== 'product') {
        return;
    }
    $old_raw = (string) $old_post->post_excerpt;
    $old_norm = sokany_psd_normalize_excerpt($old_raw);
    if ($old_norm === '') {
        return;
    }

    if (method_exists($product, 'set_short_description')) {
        $product->set_short_description($old_raw);
    }
    sokany_psd_log_block($product_id, $old_raw);
}

add_action('woocommerce_before_product_object_save', 'sokany_psd_restore_if_cleared_via_api', 5, 1);

/**
 * طبقة إضافية لمسار REST insert/update قبل ما Woo يبني الكائن النهائي.
 *
 * @param WC_Product      $product
 * @param WP_REST_Request $request
 * @return WC_Product
 */
function sokany_psd_rest_pre_insert($product, $request) {
    sokany_psd_restore_if_cleared_via_api($product);

    // لو الطلب نفسه بعت short_description فاضي صراحة، شيله من الطلب عشان ما يتكتبش فاضي.
    if (is_object($request) && method_exists($request, 'get_param')) {
        $incoming = $request->get_param('short_description');
        if (is_string($incoming) && sokany_psd_normalize_excerpt($incoming) === '') {
            $product_id = is_object($product) && method_exists($product, 'get_id') ? (int) $product->get_id() : 0;
            if ($product_id > 0 && !sokany_psd_allow_clear_for_product($product_id)) {
                $old_post = get_post($product_id);
                $old_raw = $old_post ? (string) $old_post->post_excerpt : '';
                if (sokany_psd_normalize_excerpt($old_raw) !== '') {
                    if (method_exists($request, 'set_param')) {
                        $request->set_param('short_description', $old_raw);
                    }
                    if (method_exists($product, 'set_short_description')) {
                        $product->set_short_description($old_raw);
                    }
                }
            }
        }
    }

    return $product;
}

add_filter('woocommerce_rest_pre_insert_product_object', 'sokany_psd_rest_pre_insert', 10, 2);
add_filter('woocommerce_rest_pre_insert_product_variation_object', 'sokany_psd_rest_pre_insert', 10, 2);

/**
 * صفحة أدوات بسيطة في الأدمن لعرض آخر حالات المنع.
 */
function sokany_psd_admin_menu(): void {
    add_submenu_page(
        'woocommerce',
        'حماية الوصف القصير',
        'حماية الوصف القصير',
        'manage_woocommerce',
        'sokany-protect-short-description',
        'sokany_psd_admin_page'
    );
}
add_action('admin_menu', 'sokany_psd_admin_menu');

function sokany_psd_admin_page(): void {
    if (!current_user_can('manage_woocommerce')) {
        return;
    }
    if (isset($_POST['sokany_psd_clear_log']) && check_admin_referer('sokany_psd_clear_log')) {
        delete_option(SOKANY_PSD_LOG_OPTION);
        echo '<div class="notice notice-success"><p>تم مسح سجل المنع.</p></div>';
    }
    $log = get_option(SOKANY_PSD_LOG_OPTION, []);
    if (!is_array($log)) {
        $log = [];
    }
    echo '<div class="wrap" dir="rtl">';
    echo '<h1>حماية الوصف القصير (Short Description)</h1>';
    echo '<p>السنابت يمنع أي تحديث API يفضي <code>short_description</code> لو كان فيه نص سابق. المسح اليدوي من شاشة المنتج مسموح.</p>';
    echo '<p>للسماح بالمسح عبر API لمنتج معيّن: meta <code>' . esc_html(SOKANY_PSD_META_ALLOW_CLEAR) . '</code> = <code>yes</code>.</p>';
    echo '<h2>آخر محاولات المسح الممنوعة</h2>';
    if (!$log) {
        echo '<p>لا يوجد سجل بعد.</p>';
    } else {
        echo '<table class="widefat striped"><thead><tr>';
        echo '<th>الوقت (UTC)</th><th>Product ID</th><th>Method</th><th>URI</th><th>User</th><th>UA</th>';
        echo '</tr></thead><tbody>';
        foreach ($log as $row) {
            if (!is_array($row)) {
                continue;
            }
            echo '<tr>';
            echo '<td>' . esc_html((string) ($row['at'] ?? '')) . '</td>';
            echo '<td>' . esc_html((string) ($row['product_id'] ?? '')) . '</td>';
            echo '<td>' . esc_html((string) ($row['method'] ?? '')) . '</td>';
            echo '<td><code>' . esc_html((string) ($row['uri'] ?? '')) . '</code></td>';
            echo '<td>' . esc_html((string) ($row['user_id'] ?? '')) . '</td>';
            echo '<td><code>' . esc_html((string) ($row['ua'] ?? '')) . '</code></td>';
            echo '</tr>';
        }
        echo '</tbody></table>';
    }
    echo '<form method="post" style="margin-top:1rem">';
    wp_nonce_field('sokany_psd_clear_log');
    echo '<button type="submit" name="sokany_psd_clear_log" class="button">مسح السجل</button>';
    echo '</form></div>';
}
