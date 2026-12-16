/**
 * Snippet Name: SOKANY Outlet Fields v1.0
 * Description: حقل «عيب الأوتليت» على المنتج + تصنيف outlet للـ headless storefront.
 *
 * Code Snippets:
 * - Do NOT paste a <?php opening tag
 * - Run snippet: Everywhere (أو Admin only + REST)
 * - Activate
 * - امسح الكاش
 *
 * تشغيل الموظف:
 * 1) قطعة فريدة: منتج جديد → تصنيف «أوتليت» فقط → كمية 1 → صور → اكتب العيب هنا → سعر عادي + سعر مخفّض → نشر
 * 2) موديل كتالوج: افتح المنتج → أضف تصنيف أوتليت → اكتب العيب → sale price → تحديث
 * 3) منتجات جديدة سليمة: متتحطش عليها نص عيب
 *
 * المتجر headless يقرأ meta من Woo REST ويعرضه في /outlet وصفحة المنتج.
 *
 * Source: wordpress-plugin/snippets/sokany-outlet-fields-v1.0.php
 */

if (!defined('ABSPATH')) {
    exit;
}

const SOKANY_OUTLET_META = '_sokany_outlet_defect';
const SOKANY_OUTLET_KIND_META = '_sokany_outlet_kind';
const SOKANY_OUTLET_CAT_SLUG = 'outlet';

function sokany_outlet_ensure_category(): void {
    if (!taxonomy_exists('product_cat')) {
        return;
    }
    $existing = term_exists(SOKANY_OUTLET_CAT_SLUG, 'product_cat');
    if ($existing) {
        return;
    }
    wp_insert_term('أوتليت', 'product_cat', [
        'slug' => SOKANY_OUTLET_CAT_SLUG,
        'description' => 'منتجات أوتليت (عيب ظاهر + خصم) للعرض على المتجر.',
    ]);
}

add_action('init', function () {
    sokany_outlet_ensure_category();

    register_post_meta('product', SOKANY_OUTLET_META, [
        'type' => 'string',
        'single' => true,
        'show_in_rest' => true,
        'auth_callback' => function () {
            return current_user_can('edit_products');
        },
    ]);

    register_post_meta('product', SOKANY_OUTLET_KIND_META, [
        'type' => 'string',
        'single' => true,
        'show_in_rest' => true,
        'auth_callback' => function () {
            return current_user_can('edit_products');
        },
    ]);
});

add_action('add_meta_boxes', function () {
    add_meta_box(
        'sokany_outlet_fields',
        'أوتليت — العيب والخصم',
        'sokany_outlet_render_metabox',
        'product',
        'side',
        'high'
    );
});

function sokany_outlet_render_metabox($post): void {
    $defect = (string) get_post_meta($post->ID, SOKANY_OUTLET_META, true);
    $kind = (string) get_post_meta($post->ID, SOKANY_OUTLET_KIND_META, true);
    wp_nonce_field('sokany_outlet_save', 'sokany_outlet_nonce');
    ?>
    <p style="margin:0 0 8px;color:#555;font-size:12px;line-height:1.5;">
        ضع المنتج تحت تصنيف <strong>أوتليت</strong> واضبط سعر التخفيض (Sale price).
        نسبة الخصم تُحسب تلقائيًا على المتجر من السعر العادي مقابل سعر التخفيض.
    </p>
    <p>
        <label for="sokany_outlet_defect"><strong>وصف العيب</strong></label>
        <textarea
            id="sokany_outlet_defect"
            name="sokany_outlet_defect"
            rows="4"
            style="width:100%;margin-top:4px;"
            placeholder="مثال: خدش بسيط على الباب الجانبي"
        ><?php echo esc_textarea($defect); ?></textarea>
    </p>
    <p>
        <label for="sokany_outlet_kind"><strong>النوع (اختياري)</strong></label>
        <select id="sokany_outlet_kind" name="sokany_outlet_kind" style="width:100%;margin-top:4px;">
            <option value="" <?php selected($kind, ''); ?>>—</option>
            <option value="unit" <?php selected($kind, 'unit'); ?>>قطعة فريدة</option>
            <option value="catalog" <?php selected($kind, 'catalog'); ?>>موديل كتالوج</option>
        </select>
    </p>
    <?php
}

add_action('save_post_product', function (int $post_id): void {
    if (!isset($_POST['sokany_outlet_nonce']) || !wp_verify_nonce((string) $_POST['sokany_outlet_nonce'], 'sokany_outlet_save')) {
        return;
    }
    if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) {
        return;
    }
    if (!current_user_can('edit_product', $post_id)) {
        return;
    }

    $defect = isset($_POST['sokany_outlet_defect'])
        ? sanitize_textarea_field(wp_unslash((string) $_POST['sokany_outlet_defect']))
        : '';
    if ($defect === '') {
        delete_post_meta($post_id, SOKANY_OUTLET_META);
    } else {
        update_post_meta($post_id, SOKANY_OUTLET_META, $defect);
    }

    $kind = isset($_POST['sokany_outlet_kind'])
        ? sanitize_text_field(wp_unslash((string) $_POST['sokany_outlet_kind']))
        : '';
    if ($kind !== 'unit' && $kind !== 'catalog') {
        delete_post_meta($post_id, SOKANY_OUTLET_KIND_META);
    } else {
        update_post_meta($post_id, SOKANY_OUTLET_KIND_META, $kind);
    }
}, 20);

/** Ensure meta appears in WooCommerce REST product payload. */
add_filter('woocommerce_rest_prepare_product_object', function ($response, $product) {
    if (!($response instanceof WP_REST_Response) || !is_object($product) || !method_exists($product, 'get_id')) {
        return $response;
    }
    $data = $response->get_data();
    if (!is_array($data)) {
        return $response;
    }
    $meta = isset($data['meta_data']) && is_array($data['meta_data']) ? $data['meta_data'] : [];
    $keys = [SOKANY_OUTLET_META, SOKANY_OUTLET_KIND_META];
    foreach ($keys as $key) {
        $value = get_post_meta($product->get_id(), $key, true);
        if ($value === '' || $value === null) {
            continue;
        }
        $found = false;
        foreach ($meta as $row) {
            if (is_array($row) && ($row['key'] ?? '') === $key) {
                $found = true;
                break;
            }
            if (is_object($row) && ($row->key ?? '') === $key) {
                $found = true;
                break;
            }
        }
        if (!$found) {
            $meta[] = [
                'id' => 0,
                'key' => $key,
                'value' => (string) $value,
            ];
        }
    }
    $data['meta_data'] = $meta;
    $response->set_data($data);
    return $response;
}, 10, 2);
