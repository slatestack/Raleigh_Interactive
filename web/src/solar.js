// Sun position (NOAA solar calculator algorithm) and Raleigh local time helpers.
const RAD = Math.PI / 180;

/** Sun azimuth (deg clockwise from north) and elevation (deg) for a UTC instant at lat/lon. */
export function sunPosition(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T))
    + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * RAD) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eqTime = 4 / RAD * (y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD)
    + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
    - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD));
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const tst = (((minutes + eqTime + 4 * lon) % 1440) + 1440) % 1440;
  const ha = (tst / 4 < 0 ? tst / 4 + 180 : tst / 4 - 180) * RAD;
  const latR = lat * RAD;
  const cosZ = Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(ha);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZ)));
  let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(latR) - Math.tan(decl) * Math.cos(latR)) / RAD + 180;
  az = ((az % 360) + 360) % 360;
  return { azimuth: az, elevation: 90 - zenith / RAD };
}

/** US Eastern daylight saving: second Sunday of March 2:00 to first Sunday of November 2:00 (local standard time). */
export function isEasternDST(year, month, day, hour) {
  if (month < 3 || month > 11) return false;
  if (month > 3 && month < 11) return true;
  const dow1 = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  if (month === 3) {
    const secondSunday = 1 + ((7 - dow1) % 7) + 7;
    return day > secondSunday || (day === secondSunday && hour >= 2);
  }
  const firstSunday = 1 + ((7 - dow1) % 7);
  return day < firstSunday || (day === firstSunday && hour < 1);
}

/** The UTC instant for a Raleigh clock time (hours, 0-24) on the given local calendar day. */
export function raleighToUTC(year, month, day, hours) {
  const h = Math.floor(hours);
  const offset = isEasternDST(year, month, day, h) ? 4 : 5;
  return new Date(Date.UTC(year, month - 1, day) + (hours + offset) * 3600000);
}

/** Today's date in Raleigh as {year, month, day, hours}. */
export function raleighNow() {
  const now = new Date();
  let local = new Date(now.getTime() - 5 * 3600000);
  if (isEasternDST(local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate(), local.getUTCHours())) {
    local = new Date(local.getTime() + 3600000);
  }
  return {
    year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate(),
    hours: local.getUTCHours() + local.getUTCMinutes() / 60,
  };
}

export function formatClock(hours) {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  const ampm = h < 12 ? 'AM' : 'PM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ampm}`;
}
