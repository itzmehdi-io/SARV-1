# پایش دیسک، آپ‌تایم و هشدارها

`scripts/health-alert.ts` هر پنج دقیقه توسط cron (نصب‌شده در `sarv setup`) و
به‌صورت دستی با `sarv alert` اجرا می‌شود و این موارد را بررسی می‌کند:

| بررسی | هشدار | بحرانی |
| --- | --- | --- |
| `GET /api/health` روی پورت داخلی | — | پاسخ غیر ۲۰۰ یا بدون `ok: true` / در دسترس نبودن |
| فضای دیسک مسیر مخزن | استفاده ≥ ۸۵٪ | استفاده ≥ ۹۲٪ یا فضای آزاد < ۱ گیگابایت |
| تازگی آخرین `backups/camp-attendance-*.db` | قدیمی‌تر از ۲۶ ساعت یا نبودن نسخه | — |
| `systemctl is-active camp-attendance.service` (روی لینوکس) | — | غیرفعال |
| گواهی TLS (`ALERT_TLS_HOST`، اختیاری) | کمتر از ۱۴ روز | کمتر از ۳ روز / منقضی |

## کانال اطلاع‌رسانی

فایل `deploy/alert.env.example` را به `/etc/camp-attendance-alert.env` (با
دسترسی `600`، مالک root) کپی کنید و یکی از این‌ها را پر کنید:

- **تلگرام (پیشنهادی):** `ALERT_TELEGRAM_BOT_TOKEN` و `ALERT_TELEGRAM_CHAT_ID`.
  ربات را از `@BotFather` بسازید، به آن پیام بدهید و chat id را از
  `https://api.telegram.org/bot<TOKEN>/getUpdates` بردارید.
- **وب‌هوک عمومی:** `ALERT_WEBHOOK_URL` (بدنهٔ `POST` شامل
  `{ "text": "...", "source": "camp-attendance" }`).

اگر هیچ کانالی تنظیم نشود، اسکریپت فقط در `backups/alert.log` (خروجی cron)
می‌نویسد و کد خروج همیشه صفر است تا cron ایمیل خطا نفرستد.

وضعیت هشدارهای فعال در `data/alert-state.json` نگه داشته می‌شود: هشدار جدید
بلافاصله ارسال می‌شود، تا وقتی مشکل باقی است هر ۶ ساعت یادآوری می‌شود
(`ALERT_REMINDER_HOURS`)، و با رفع مشکل یک پیام «برطرف شد» همراه مدت بروز
فرستاده می‌شود.

## تست دستی

```bash
sudo sarv alert
tail -n 20 /srv/camp-attendance/backups/alert.log
curl -s http://127.0.0.1:3000/api/health
```

## مانیتور آپ‌تایم خارجی (لازم)

cron روی همان سرور نمی‌تواند «خاموش بودن سرور» یا قطع اینترنت را اطلاع بدهد.
یک مانیتور رایگان بیرونی (UptimeRobot، Better Stack، Healthchecks.io و مانند
آن) را روی `https://<domain>/api/health` با بازهٔ ۱–۵ دقیقه تنظیم کنید تا
بازهٔ پاسخ ۲۰۰ و وجود `"ok":true` را چک کند و در قطعی به تلگرام/ایمیل هشدار
بدهد. این endpoint فقط زنده بودن Node و اتصال SQLite را برمی‌گرداند و دادهٔ
عضوی ندارد.

## محدودیت منابع سرویس

یونیت `deploy/camp-attendance.service` حالا `MemoryHigh=384M`، `MemoryMax=512M`،
`TasksMax=256` و `CPUQuota=150%` دارد (یافتهٔ F4 ممیزی) تا یک گزارش یا بیلد
خارج از کنترل، nginx و SSH را روی VPS کوچک نبلعد. اگر حافظهٔ مصرفی سرور شما
بیش از این است، مقدارها را در `/etc/systemd/system/camp-attendance.service`
بالا ببرید و `systemctl daemon-reload && systemctl restart camp-attendance` را
اجرا کنید.
