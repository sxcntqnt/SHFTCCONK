Add a systemd user service and timer

Create the directory:
mkdir -p ~/.config/systemd/user

Create ~/.config/systemd/user/matatu-payment-worker.service


2. Use cron instead of systemd
Your previous backup scheduling used root's crontab. We can use that same scheduling mechanism here, with a one-minute recovery interval.
mkdir -p logs
crontab -e


Add:
* * * * * cd /sec/root/FLTM/SHFTCCONK && /sec/root/.nvm/versions/node/v22.22.0/bin/node scripts/payments/worker.mjs >> /var/log/sxcntqnt/payment-worker.log 2>&1


Check the installed entry:
crontab -l


Inspect worker output:
tail -f logs/payment-worker.log


mkdir -p /var/log/sxcntqnt
touch /var/log/sxcntqnt/payment-worker.log
chmod 755 /var/log/sxcntqnt
chmod 644 /var/log/sxcntqnt/payment-worker.log
