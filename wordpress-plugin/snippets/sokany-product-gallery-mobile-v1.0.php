/**
 * Snippet Name: SOKANY Product Gallery Mobile Fix v1.0
 * Description: يحمّل صورة الجاليري الرئيسية فوراً في صفحة المنتج حتى تظهر فوق الصور المصغرة على الموبايل.
 *
 * Code Snippets:
 * - Do NOT paste a <?php opening tag
 * - Run snippet: Only run on site front-end
 * - Activate
 * - امسح كاش LiteSpeed ثم اختبر صفحة المنتج من الموبايل
 *
 * السبب:
 * - ووردبريس يحط loading="lazy" على صورة الجاليري الرئيسية.
 * - الصورة دي جوه سلايدر WoodMart، وعلى الموبايل أحياناً ما بتترسمش.
 * - الصور المصغرة بتظهر، فمكان الصورة الكبيرة يفضل فاضي وتبان المصغرات تحت الفراغ.
 *
 * Source: wordpress-plugin/snippets/sokany-product-gallery-mobile-v1.0.php
 * Site: sokany-eg.com
 * WordPress only — لا يلمس Next.js / Vercel / CS.
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * أول صورة في جاليري المنتج تتحمّل فوراً، من غير lazy.
 */
function sokany_pgm_is_product_page()
{
    return function_exists('is_product') && is_product();
}

function sokany_pgm_force_eager_img($html, $is_main)
{
    if (!is_string($html) || $html === '' || stripos($html, '<img') === false) {
        return $html;
    }

    return preg_replace_callback('/<img\b[^>]*>/i', function ($match) use ($is_main) {
        $img = $match[0];

        if ($is_main) {
            if (preg_match('/\sloading=(["\'])lazy\1/i', $img)) {
                $img = preg_replace('/\sloading=(["\'])lazy\1/i', ' loading="eager"', $img, 1);
            } elseif (!preg_match('/\sloading=/i', $img)) {
                $img = preg_replace('/<img\b/i', '<img loading="eager"', $img, 1);
            }

            if (!preg_match('/\sfetchpriority=/i', $img)) {
                $img = preg_replace('/<img\b/i', '<img fetchpriority="high"', $img, 1);
            }
        }

        if (!preg_match('/\sdata-no-lazy=/i', $img)) {
            $img = preg_replace('/<img\b/i', '<img data-no-lazy="1"', $img, 1);
        }

        if (preg_match('/\sclass=(["\'])(.*?)\1/i', $img, $m)) {
            if (stripos($m[2], 'skip-lazy') === false) {
                $img = preg_replace('/\sclass=(["\'])(.*?)\1/i', ' class=$1$2 skip-lazy$1', $img, 1);
            }
        } else {
            $img = preg_replace('/<img\b/i', '<img class="skip-lazy"', $img, 1);
        }

        return $img;
    }, $html, 1);
}

add_filter('woocommerce_single_product_image_thumbnail_html', function ($html, $attachment_id) {
    static $index = 0;
    $index++;
    return sokany_pgm_force_eager_img($html, $index === 1);
}, 99, 2);

add_action('wp_head', function () {
    if (!sokany_pgm_is_product_page()) {
        return;
    }
    ?>
<style id="sokany-product-gallery-mobile-v1">
.single-product .woocommerce-product-gallery,
.single-product .woocommerce-product-gallery .wd-gallery-images,
.single-product .woocommerce-product-gallery .wd-gallery-images img {
  opacity: 1 !important;
  visibility: visible !important;
}
.single-product .woocommerce-product-gallery .wd-gallery-images img {
  display: block !important;
  width: 100% !important;
  height: auto !important;
  max-width: 100% !important;
}
.single-product .wd-single-gallery,
.single-product .product-images {
  width: 100%;
  max-width: 100%;
}
</style>
    <?php
}, 99);

add_action('wp_footer', function () {
    if (!sokany_pgm_is_product_page()) {
        return;
    }
    ?>
<script id="sokany-product-gallery-mobile-v1-js">
(function () {
  function forceMainImage(img) {
    if (!img) return;
    img.loading = "eager";
    img.setAttribute("loading", "eager");
    img.setAttribute("fetchpriority", "high");
    img.setAttribute("data-no-lazy", "1");
    img.classList.add("skip-lazy");

    var src = img.getAttribute("src") || "";
    var dataSrc = img.getAttribute("data-src") || "";
    if (dataSrc && (!src || src.indexOf("data:") === 0)) {
      img.setAttribute("src", dataSrc);
    }

    if (img.getAttribute("srcset") && img.currentSrc && img.naturalWidth === 0) {
      var current = img.getAttribute("src");
      img.removeAttribute("src");
      img.setAttribute("src", current);
    }
  }

  function revealGallery() {
    if (!document.body.classList.contains("single-product")) return;
    var gallery = document.querySelector(".woocommerce-product-gallery");
    if (!gallery) return;

    gallery.style.opacity = "1";
    gallery.style.visibility = "visible";

    var imgs = gallery.querySelectorAll(".wd-gallery-images img, .woocommerce-product-gallery__image img");
    if (imgs.length) forceMainImage(imgs[0]);

    if (window.woodmartThemeModule && woodmartThemeModule.$document) {
      woodmartThemeModule.$document.trigger("wood-images-loaded");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", revealGallery);
  } else {
    revealGallery();
  }
  window.addEventListener("load", revealGallery);
  setTimeout(revealGallery, 400);
  setTimeout(revealGallery, 1200);
})();
</script>
    <?php
}, 99);
