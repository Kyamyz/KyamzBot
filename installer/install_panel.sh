#!/usr/bin/env bash
# KyamzzPanel remote installer entrypoint.
# Safety-first preflight. Installation routines are version-specific and must
# be validated against the official Pterodactyl release documentation before use.
set -Eeuo pipefail
VERSION="${1:-}"
DOMAIN="${2:-}"
ADMIN_EMAIL="${3:-}"
ADMIN_USER="${4:-}"
ADMIN_PASSWORD="${5:-}"
RAM_GB="${6:-}"

fail(){ echo "ERROR: $*" >&2; exit 1; }
step(){ echo "STEP:$*"; }

[[ $EUID -eq 0 ]] || fail "Jalankan melalui akun root."
[[ "$VERSION" == "1" || "$VERSION" == "2" ]] || fail "Versi panel harus 1 atau 2."
[[ -n "$DOMAIN" && -n "$ADMIN_EMAIL" && -n "$ADMIN_USER" && -n "$ADMIN_PASSWORD" ]] || fail "Parameter instalasi tidak lengkap."
[[ "$RAM_GB" =~ ^[0-9]+$ ]] || fail "RAM harus berupa angka GB."
[[ -f /etc/os-release ]] || fail "OS tidak dikenali."
. /etc/os-release
[[ "$ID" == "ubuntu" ]] || fail "Saat ini hanya Ubuntu yang didukung; terdeteksi: $ID."
[[ "$VERSION_ID" == "22.04" || "$VERSION_ID" == "24.04" ]] || fail "Gunakan Ubuntu 22.04 atau 24.04."
command -v systemctl >/dev/null || fail "systemd tidak tersedia."
command -v curl >/dev/null || fail "curl tidak tersedia."

step "Preflight berhasil: Ubuntu $VERSION_ID, Panel v$VERSION."
step "Validasi domain dan DNS perlu dipastikan oleh operator."
step "Mode aman: belum ada perubahan sistem yang dilakukan oleh build awal ini."
cat >&2 <<'NOTICE'
Build awal KyamzzPanel sudah menghubungkan wizard Telegram, validasi input,
dan autentikasi SSH dengan host-key checking. Routine instalasi Panel/Wings
belum diaktifkan pada build ini. Tidak ada klaim instalasi sukses.
Ikuti dokumentasi resmi Pterodactyl untuk prosedur instalasi yang sesuai
dengan versi Panel yang dipilih sebelum mengaktifkan routine instalasi.
NOTICE
exit 78
