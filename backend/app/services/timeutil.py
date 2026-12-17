"""
Time helpers. Everything is stored in UTC; every business period
(day / week / month / financial year) is evaluated in IST (UTC+05:30),
because Indian compliance reporting follows the local calendar.
"""
from datetime import datetime, date, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30), name="IST")
UTC = timezone.utc


def now_utc() -> datetime:
    return datetime.now(UTC)


def as_utc(dt: datetime | None) -> datetime | None:
    """Normalise a DB/user datetime to aware UTC (naive values are treated as UTC)."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def to_ist(dt: datetime) -> datetime:
    return as_utc(dt).astimezone(IST)


def ist_midnight(d: date) -> datetime:
    """IST midnight of a date, returned as aware UTC."""
    return datetime(d.year, d.month, d.day, tzinfo=IST).astimezone(UTC)


def hour_floor(dt: datetime) -> datetime:
    """Start of the IST hour containing dt, as aware UTC.

    Roll-up buckets are aligned to IST hours (xx:30 UTC) so that IST day,
    week and month boundaries never split a bucket.
    """
    local = to_ist(dt).replace(minute=0, second=0, microsecond=0)
    return local.astimezone(UTC)


def ist_today(ref: datetime | None = None) -> date:
    return to_ist(ref or now_utc()).date()


def week_start(d: date) -> date:
    """Monday of the ISO week containing d."""
    return d - timedelta(days=d.weekday())


def month_start(d: date) -> date:
    return d.replace(day=1)


def add_months(d: date, n: int) -> date:
    y, m = divmod(d.month - 1 + n, 12)
    return date(d.year + y, m + 1, 1)


def fy_start(d: date) -> date:
    """Indian financial year starts on 1 April."""
    return date(d.year if d.month >= 4 else d.year - 1, 4, 1)


def fy_label(start: date) -> str:
    return f"FY {start.year}-{str(start.year + 1)[-2:]}"


def period_bounds(kind: str, anchor: date) -> tuple[date, date]:
    """[start, end) in IST dates for the period of `kind` containing `anchor`."""
    if kind == "day":
        return anchor, anchor + timedelta(days=1)
    if kind == "week":
        s = week_start(anchor)
        return s, s + timedelta(days=7)
    if kind == "month":
        s = month_start(anchor)
        return s, add_months(s, 1)
    if kind == "year":
        s = fy_start(anchor)
        return s, date(s.year + 1, 4, 1)
    raise ValueError(f"unknown period kind {kind}")


def previous_period_start(kind: str, start: date) -> date:
    if kind == "day":
        return start - timedelta(days=1)
    if kind == "week":
        return start - timedelta(days=7)
    if kind == "month":
        return add_months(start, -1)
    if kind == "year":
        return date(start.year - 1, 4, 1)
    raise ValueError(kind)


def period_label(kind: str, start: date) -> str:
    if kind == "day":
        return start.strftime("%d %b %Y")
    if kind == "week":
        end = start + timedelta(days=6)
        iso = start.isocalendar()
        return f"W{iso[1]:02d} · {start.strftime('%d %b')} – {end.strftime('%d %b %Y')}"
    if kind == "month":
        return start.strftime("%B %Y")
    if kind == "year":
        return fy_label(start)
    return str(start)
