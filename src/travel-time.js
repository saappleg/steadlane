export function travelTime(ride, now = Date.now()) {
  if (!ride?.extraTime || !["in_progress", "completed"].includes(ride.status)) return null;
  const done = ride.status === "completed";
  const start = Date.parse(ride.inProgressAt);
  if (!Number.isFinite(start) || !(ride.durationMinutes > 0)) return null;
  const stop = Date.parse(ride.waitStartedAt);
  const paused = !done && Number.isFinite(stop);
  const until = paused ? Math.max(stop, start) : now + (ride.serverOffset || 0);
  const seconds = Math.max(0, Math.floor((until - start) / 1000) - ride.pauseSeconds);
  const remaining = (ride.durationMinutes + 5) * 60 - seconds;
  const extra = done ? ride.extraSeconds : Math.max(0, -remaining);
  const accrued = Math.floor(extra / 2);
  const fee = done ? ride.extraCents : accrued >= 50 ? accrued : 0;
  const paid = ride.extraPaidAt ? fee - ride.extraRefund : 0;
  return { done, paused, remaining, extra, accrued, fee, paid,
    due: done && !ride.extraPaidAt && !ride.extraRefund && ride.paymentStatus === "paid" ? fee : 0 };
}

export function elapsedLabel(seconds) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
