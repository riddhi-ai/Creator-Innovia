"""Personal calendar CRUD plus live, role-authorized task and campaign dates."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from auth import require_user, check_origin
from database import db, object_id
from collaborations import campaign_scope
from tasks import task_scope
from models import CalendarEventData

router = APIRouter(prefix="/auth/calendar", tags=["Calendar"],
                   dependencies=[Depends(check_origin)])


def event_scope(user):
    return {"owner_id": user["id"]}


def personal(doc):
    return {"id": str(doc["_id"]), "kind": "personal", "editable": True,
            "title": doc["title"], "date": doc["date"], "time": doc.get("time"),
            "category": doc.get("category", "Personal"), "notes": doc.get("notes", "")}


@router.get("")
def calendar(user=Depends(require_user)):
    events = [personal(doc) for doc in db.calendar_events.find(event_scope(user))]
    for c in db.collaborations.find(campaign_scope(user), {"brand":1,"tagline":1,"dueDate":1,"status":1}):
        events.append({"id": "campaign:" + str(c["_id"]), "kind": "campaign", "editable": False,
                       "title": c["brand"], "date": c["dueDate"], "time": None,
                       "category": "Campaign", "notes": c["tagline"], "status": c["status"]})
    if user["role"] != "collaborator":
        for t in db.tasks.find(task_scope(user), {"title":1,"due_date":1,"stage":1,"done":1}):
            events.append({"id": "task:" + str(t["_id"]), "kind": "task", "editable": False,
                           "title": t["title"], "date": t["due_date"], "time": None,
                           "category": "Task", "notes": t["stage"],
                           "status": "Completed" if t["done"] else "Open"})
    return sorted(events, key=lambda e: (e["date"], e["time"] or "", e["title"].lower()))


@router.post("/events", status_code=201)
def create_event(data: CalendarEventData, user=Depends(require_user)):
    doc = {**data.model_dump(mode="json"), **event_scope(user),
           "created_at": datetime.now(timezone.utc)}
    result = db.calendar_events.insert_one(doc)
    return {"message": "Calendar event created", "id": str(result.inserted_id)}


@router.get("/events/{event_id}")
def get_event(event_id: str, user=Depends(require_user)):
    doc = db.calendar_events.find_one({"_id": object_id(event_id), **event_scope(user)})
    if not doc:
        raise HTTPException(404, "Calendar event not found.")
    return personal(doc)


@router.put("/events/{event_id}")
def update_event(event_id: str, data: CalendarEventData, user=Depends(require_user)):
    result = db.calendar_events.update_one(
        {"_id": object_id(event_id), **event_scope(user)},
        {"$set": {**data.model_dump(mode="json"), "updated_at": datetime.now(timezone.utc)}})
    if not result.matched_count:
        raise HTTPException(404, "Calendar event not found.")
    return {"message": "Calendar event updated"}


@router.delete("/events/{event_id}")
def delete_event(event_id: str, user=Depends(require_user)):
    result = db.calendar_events.delete_one({"_id": object_id(event_id), **event_scope(user)})
    if not result.deleted_count:
        raise HTTPException(404, "Calendar event not found.")
    return {"message": "Calendar event deleted"}
