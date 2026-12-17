"""
Reports: daily, weekly, monthly and annual (financial year) compliance reports.

GET /reports/{kind}?date=YYYY-MM-DD&format=json|csv|html
  kind   : daily | weekly | monthly | annual
  date   : any date inside the wanted period (defaults to the last complete period;
           for annual, the current financial year to date)
  format : json (default), csv (spreadsheet), html (print-ready -> PDF)

Every download is logged in the `reports` table (GET /reports/history).
"""
import json
from datetime import date, datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse, Response
from sqlalchemy.orm import Session

from app import auth, models
from app.database import get_db
from app.deps import resolve_factory
from app.services import report_builder
from app.services.timeutil import add_months, ist_midnight, ist_today, period_bounds

router = APIRouter(prefix="/reports", tags=["Reports"])


def _default_anchor(kind: str) -> date:
    today = ist_today()
    if kind == "daily":
        return today - timedelta(days=1)
    if kind == "weekly":
        return today - timedelta(days=today.weekday() + 1)  # Sunday of last week
    if kind == "monthly":
        return add_months(today.replace(day=1), -1)
    return today


@router.get("/history")
def history(
    factory_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    factory = resolve_factory(db, current_user, factory_id)
    rows = db.query(models.Report).filter(models.Report.factory_id == factory.id).order_by(
        models.Report.generated_at.desc()).limit(50).all()
    return [{"id": r.id, "report_type": r.report_type, "period_start": r.report_period_start,
             "period_end": r.report_period_end, "generated_at": r.generated_at,
             "summary": json.loads(r.summary) if r.summary else None} for r in rows]


@router.get("/{kind}")
def get_report(
    kind: str,
    date_: Optional[date] = Query(None, alias="date"),
    format: str = Query("json", pattern="^(json|csv|html)$"),
    factory_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    if kind == "compliance":
        kind = "annual"
    if kind not in report_builder.KIND_TO_PERIOD:
        raise HTTPException(404, "Report type must be daily, weekly, monthly or annual")
    factory = resolve_factory(db, current_user, factory_id)
    anchor = date_ or _default_anchor(kind)
    if anchor > ist_today():
        raise HTTPException(400, "Cannot generate a report for a future period")

    rep = report_builder.build_report(db, factory, kind, anchor)

    s, e = period_bounds(report_builder.KIND_TO_PERIOD[kind], anchor)
    db.add(models.Report(
        factory_id=factory.id, report_type=kind,
        report_period_start=ist_midnight(s), report_period_end=ist_midnight(e),
        summary=json.dumps({"format": format, "label": rep["period"]["label"], **{
            k: rep["summary"][k] for k in ("scope1_t", "scope2_t", "total_t", "change_pct")}}),
        generated_by=current_user.id,
    ))
    db.commit()

    slug = f"carbonseed-{kind}-{factory.name.lower().replace(' ', '-')}-{s.isoformat()}"
    if format == "csv":
        return Response(report_builder.to_csv(rep), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="{slug}.csv"'})
    if format == "html":
        return HTMLResponse(report_builder.to_html(rep),
                            headers={"Content-Disposition": f'inline; filename="{slug}.html"'})
    return rep
