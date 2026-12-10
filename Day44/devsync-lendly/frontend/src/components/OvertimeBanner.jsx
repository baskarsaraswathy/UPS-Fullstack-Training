import { IconClock } from "./Icons";

const GRACE_MS = 15 * 60 * 1000;

export function getOvertimeMetrics(booking) {
	if (!booking) return null;
	const minutes = Number(booking.overtimeMinutes || 0);
	const fee = Number(booking.overtimeFee || 0);
	if (minutes <= 0 && fee <= 0) return null;

	const hours = Math.max(1, Math.ceil(minutes / 60));
	const deposit = Number(booking.securityDeposit ?? booking.item?.securityDeposit ?? 0);
	const deducted = Number(
		booking.deductedAmount != null ? booking.deductedAmount : Math.min(fee, deposit)
	);
	const balanceDue = Number(
		booking.overtimeBalanceDue != null
			? booking.overtimeBalanceDue
			: Math.max(0, fee - deducted)
	);
	const remainingDeposit = Math.max(0, deposit - deducted);

	return {
		minutes,
		hours,
		fee,
		deposit,
		deducted,
		balanceDue,
		remainingDeposit,
	};
}

export function estimateLiveOvertime(booking) {
	if (!booking?.endTime) return null;
	const endMs = new Date(booking.endTime).getTime();
	if (Number.isNaN(endMs)) return null;
	const nowMs = Date.now();
	if (nowMs <= endMs + GRACE_MS) return null;

	const minutes = Math.max(16, Math.ceil((nowMs - endMs) / 60000));
	const hours = Math.ceil(minutes / 60);
	const hourlyRate = Number(booking.item?.rentalPrice ?? booking.price ?? 0);
	const fee = hours * hourlyRate;
	const deposit = Number(booking.securityDeposit ?? booking.item?.securityDeposit ?? 0);
	const deducted = Math.min(fee, deposit);
	const balanceDue = Math.max(0, fee - deducted);

	return {
		minutes,
		hours,
		hourlyRate,
		fee,
		deposit,
		deducted,
		balanceDue,
	};
}

export function OvertimeBadge({ booking }) {
	const metrics = getOvertimeMetrics(booking);
	if (!metrics) return null;
	return (
		<span className="overtime-badge-pill">
			<IconClock size={12} />
			Overtime Return (+{metrics.hours}h)
		</span>
	);
}

export function OvertimeBreakdownCard({ booking, role = "borrower" }) {
	const metrics = getOvertimeMetrics(booking);
	if (!metrics) return null;

	const hasDamageClaim = Boolean(booking.hasClaim);
	return (
		<div className="overtime-breakdown-box">
			<div className="overtime-breakdown-header">
				<span className="overtime-badge-pill">
					<IconClock size={12} />
					Overtime Return
				</span>
				<span className="overtime-breakdown-late">
					{metrics.minutes} min late ({metrics.hours} {metrics.hours === 1 ? "hr" : "hrs"} billed after 15-min grace)
				</span>
			</div>
			<div className="overtime-breakdown-row">
				<span>
					<strong>Overtime Fee:</strong> ₹{metrics.fee.toFixed(2)} deducted from deposit
					{metrics.balanceDue > 0 ? ` (₹${metrics.deducted.toFixed(2)} from deposit)` : ""}
				</span>
				{metrics.balanceDue > 0 && (
					<span>
						<strong>Balance Due:</strong> ₹{metrics.balanceDue.toFixed(2)}
					</span>
				)}
				<span>
					<strong>{hasDamageClaim ? "Remaining Deposit (Held):" : "Remaining Deposit:"}</strong>{" "}
					₹{metrics.remainingDeposit.toFixed(2)}
				</span>
			</div>
			<p className="overtime-breakdown-note">
				{role === "lender"
					? `₹${metrics.deducted.toFixed(2)} overtime fee is credited toward your payout${
							hasDamageClaim ? " (remaining deposit held pending open damage claim)." : "."
					  }`
					: `Late returns beyond the 15-minute grace window deduct 5 Trust Score points${
							hasDamageClaim ? " and deposit release awaits damage claim resolution." : "."
					  }`}
			</p>
		</div>
	);
}
