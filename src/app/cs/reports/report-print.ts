export function escapeReportHtml(value: string) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function openReportPdfWindow(title: string, bodyHtml: string) {
  const printWindow = window.open("", "_blank", "width=1200,height=800");
  if (!printWindow) {
    window.alert("اسمح بالنوافذ المنبثقة لتصدير PDF.");
    return;
  }

  printWindow.document.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeReportHtml(title)}</title>
  <style>
    body { font-family: Tahoma, Arial, sans-serif; margin: 16px; color: #14213D; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 12px; margin: 0 0 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #cfcfcf; padding: 4px 6px; text-align: right; vertical-align: top; }
    th { background: #14213D; color: #fff; }
    .hint { color: #14213D; }
    @media print { .hint { display: none; } }
  </style>
</head>
<body>
  <p class="hint">من نافذة الطباعة اختار حفظ كـ PDF.</p>
  ${bodyHtml}
</body>
</html>`);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}
