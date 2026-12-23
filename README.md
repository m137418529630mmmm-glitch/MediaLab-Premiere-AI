# MediaLab AI Studio v1.0.0 — Windows EXE + Transitions Studio + Auto-Updater

مشروع GitHub جاهز لبناء برنامج ويندوز (`.exe`) تلقائياً فور رفع الملفات، متوافق مع **Adobe Premiere Pro 2022 و2024 وأحدث**، ويشمل:

- **بناء ونشر فوري على GitHub Actions**: بمجرد عمل `push` على `main` يبدأ البناء تلقائياً ويُنشئ Release جاهز بملف `MediaLab-AI-Studio-Setup-1.0.0.exe`.
- **تحديث تلقائي (Auto-Update)**: يرتبط البرنامج تلقائياً بمستودعك على GitHub (بدون تعديل يدوي للاسم)، وعند رفع أي إصدار جديد يتحدث البرنامج عند المستخدمين تلقائياً.
- **فحص ذكي للأدوات (Smart Runtime)**: يفحص جهازك أولاً؛ لو `FFmpeg` أو `Node.js` أو `Cloudflared` موجودين بالفعل لا يعيد تحميلهم، ويحمّل الناقص فقط في مجلد خاص بالبرنامج.
- **حذف نظيف بالكامل (Clean Uninstall)**: عند مسح البرنامج من الويندوز، تُحذف الإضافة من Premiere Pro وكل الأدوات المحمّلة داخل البرنامج تلقائياً.
- **برنامج الانتقالات (Transitions Studio)**: معاينة حية وتصدير مباشر بفيديو شفاف (`ProRes 4444 .mov` / `QuickTime Alpha` / `MP4`).

---

## طريقة الرفع على GitHub (يبدأ البناء فوراً)

```bash
git init
git add .
git commit -m "Release v1.0.0"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

1. فور الرفع، افتح تبويب **Actions** وستجد البناء شغالاً تلقائياً.
2. بعد ~3 دقائق ستجد ملف **`MediaLab-AI-Studio-Setup-1.0.0.exe`** جاهزاً في صفحة **Releases** (وكذلك في **Artifacts**).

## طريقة إصدار تحديث جديد يتحدث تلقائياً عند المستخدمين

1. عدّل الكود ثم غيّر رقم النسخة في ملف `package.json` (مثلاً `"version": "1.0.1"`).
2. اعمل `git push` على GitHub.
3. سيُبنى التحديث ويُنشر تلقائياً في **Releases** مع ملف `latest.yml`، وبمجرد فتح المستخدم للبرنامج سيحمّل التحديث ويثبته تلقائياً!
