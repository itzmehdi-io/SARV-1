# اسکنر کارت کمپ (اپ اندروید)

اپ اندرویدی مدیران: کارت عضویت را جلوی دوربین می‌گیرید، پنل ورود/خروج همان
عضو روی دوربین باز می‌شود و با یک دکمه ثبت می‌کنید — بدون خروج از اسکنر.

- بسته: `ir.dastgheib.campscanner`
- ارتباط: مستقیم با `POST /api/admin/scan` روی سایت (با کوکی نشست ادمین و
  هدر `Origin`)؛ بدون هیچ واسطه یا سرویس بیرونی
- مجوزها: فقط `INTERNET · `ACCESS_NETWORK_STATE`` و `CAMERA`
- حداقل اندروید: 5.0 (API 21)

## ساختار

```
scanner/
├── app/src/main/
│   ├── java/ir/dastgheib/campscanner/
│   │   ├── LoginActivity.java   # ورود با حساب پنل مدیر
│   │   ├── ScanActivity.java    # دوربین + پنل نتیجه + دکمه ثبت
│   │   ├── ApiClient.java       # HTTP، کوکی نشست و هدر Origin
│   │   └── Prefs.java           # آدرس سایت و نشست ذخیره‌شده
│   ├── res/                     # layout، رشته‌ها، رنگ‌ها و drawableها
│   └── AndroidManifest.xml
└── build.gradle / settings.gradle / gradle.properties
```

## پیش‌نیاز ساخت

- JDK 17
- Android SDK با `compileSdk 34` (از Android Studio یا `sdkmanager`)
- Gradle 8.7 یا جدیدتر (نسخهٔ AGP پین‌شده: `8.5.2`)

> پروژه Gradle Wrapper ندارد؛ ساخت با Gradle نصب‌شده روی سیستم یا از طریق
> Android Studio انجام می‌شود.

## ساخت

```bash
cd scanner
gradle :app:assembleDebug      # نسخهٔ تستی
gradle :app:assembleRelease    # نسخهٔ انتشار (بدون امضا)
```

خروجی: `app/build/outputs/apk/release/app-release-unsigned.apk`
(امضا با `minifyEnabled false` و بدون `signingConfig` انجام می‌شود؛
`keystore` عمداً در مخزن نیست.)

## چک‌لیست انتشار (Release)

1. `versionCode` را یکی بالا ببر و `versionName` را مطابق برچسب تنظیم کن
   (در `app/build.gradle`).
2. `gradle :app:assembleRelease` را بزن و APK را امضا کن
   (`apksigner sign --ks <keystore> ...` یا از Android Studio).
3. نام فایل خروجی را مطابق قرارداد قبلی بگذار:
   `camp-dastgheib-scanner-v<versionName>.apk`
   (مثال: `camp-dastgheib-scanner-v1.2.apk`).
4. برچسب بساز و با `gh release` منتشر کن؛ در بدنهٔ Release حتماً شامل شود:
   - تغییرات نسخه (فیکس‌ها به‌صورت بولت)
   - جدول مشخصات فنی: بسته، `versionCode/versionName`، حداقل اندروید،
     مجوزها، `md5sum` و حجم فایل
5. بعد از انتشار، `md5sum` اعلام‌شده را با فایل آپلودشده چک کن.

## قرارداد شبکه (مهم برای تغییرات سرور)

- ورود: `POST /login` بدون دنبال‌کردن ریدایرکت؛ کوکی `camp_sid=...` باید به
  صورت `name=value` روی درخواست‌های بعدی برگردد.
- هر درخواست نوشتنی باید هدر `Origin` برابر با آدرس سایت داشته باشد،
  وگرنه سرور 403 برمی‌گرداند (محافظ same-site).
- توکن کارت هم به‌صورت بارکد خطی (توکن خام) و هم به‌صورت QR
  (`/pass/<token>`) پذیرفته می‌شود.
