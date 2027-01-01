"""Optional REAL integration test. Creates unique, disposable accounts and sample records.
The passwords appear only on the user's local terminal; the database stores hashes.
"""
from datetime import date, timedelta, datetime, timezone
import http.cookiejar
import json
import secrets
import sys
import urllib.request
import urllib.error

from database import db, client, object_id
from auth import password_hash

BASE = "http://127.0.0.1:8000"
class API:
    def __init__(self):
        self.opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.count=0
    def call(self,method,path,body=None,expect=200):
        raw=json.dumps(body).encode() if body is not None else None
        req=urllib.request.Request(BASE+path,data=raw,method=method,
            headers={"Content-Type":"application/json"} if raw is not None else {})
        try:
            r=self.opener.open(req,timeout=30)
            code=r.status; payload=json.load(r)
        except urllib.error.HTTPError as e:
            code=e.code
            try:payload=json.load(e)
            except Exception:payload={}
        if code!=expect:
            # Only report method, path and status, not submitted secrets.
            raise RuntimeError(f"{method} {path}: expected {expect}, got {code}")
        self.count+=1
        return payload

def main():
    suffix=secrets.token_hex(4)
    accounts={}
    for role,email,proof in [
        ("creator",f"creator.demo.{suffix}@example.com","@demo.creator"),
        ("member",f"member.demo.{suffix}@example.com",None),
        ("collaborator",f"brand.demo.{suffix}@studio.example.com","https://studio.example.com"),
    ]:
        name={"creator":"Demo Creator","member":"Demo Team Member","collaborator":"Demo Brand"}[role]
        password=secrets.token_urlsafe(24)+"!9a"
        # Local administrator provisioning only, not a web signup bypass.
        # Fictional inboxes cannot receive an OTP. Never mark these as verified.
        doc={"name":name,"email":email,"role":role,"niche":"lifestyle",
             "password_hash":password_hash(password),"demo_account":True,
             "created_at":datetime.now(timezone.utc)}
        if role!="member":doc["role_proof"]=proof
        db.users.insert_one(doc)
        api=API()
        login={"email":email,"password":password,"role":role}
        api.call("POST","/auth/login",login)
        print(f"\nCREATED {role.upper()} TEST ACCOUNT",flush=True)
        print(f"Email: {email}\nPassword: {password}",flush=True)
        user=api.call("GET","/auth/me")["user"]
        assert user["email"]==email and user["role"]==role and user["demo_account"] and not user["email_verified"]
        saved=db.users.find_one({"email":email})
        assert saved and saved["password_hash"].startswith("scrypt$") and saved["password_hash"]!=password
        api.call("POST","/auth/logout")
        api.call("GET","/auth/me",expect=401)
        api.call("POST","/auth/login",login)
        assert api.call("GET","/auth/me")["user"]["id"]==user["id"]
        accounts[role]=(api,email,user)
    creator,ce,cu=accounts["creator"]; member,me,mu=accounts["member"]; brand,be,bu=accounts["collaborator"]
    creator.call("POST","/auth/team/members",{"member_email":me},201)
    today=date.today();due=(today+timedelta(days=10)).isoformat()
    campaign=creator.call("POST","/auth/collaborations",{"brand":"Demo Studio","tagline":"Sample product campaign",
       "platform":"Instagram","status":"Planned","dueDate":due,"fee":12000,"received":4000,
       "briefNotes":"Sample campaign created by the local test.","collaborator_email":be},201)["id"]
    expense=creator.call("POST","/auth/expenses",{"desc":"Demo editing cost","collab":"Demo Studio",
        "category":"Editing","amount":1500,"date":today.isoformat()},201)["id"]
    task=creator.call("POST","/auth/tasks",{"title":"Demo edit first draft","collaboration_id":campaign,
        "stage":"Editing","assignee_email":me,"due_date":due,"done":False},201)["id"]
    member.call("GET","/auth/expenses",expect=403)
    brand.call("GET","/auth/expenses",expect=403)
    brand.call("GET","/auth/tasks",expect=403)
    member_campaign=member.call("GET","/auth/collaborations/"+campaign)
    assert "fee" not in member_campaign and "received" not in member_campaign
    assert member.call("GET","/auth/tasks/"+task)["title"]=="Demo edit first draft"
    member.call("PATCH","/auth/tasks/"+task+"/status",{"done":True})
    time_log=member.call("POST","/auth/team/time-logs",{"collaboration_id":campaign,
        "activity":"Demo editing session","date":today.isoformat(),"hours":1.5},201)["id"]
    brand.call("PATCH","/auth/collaborations/"+campaign+"/brief",{"tagline":"Updated demo brief",
        "dueDate":due,"briefNotes":"Collaborator's real saved demo brief."})
    assert creator.call("GET","/auth/collaborations/"+campaign)["tagline"]=="Updated demo brief"
    assert creator.call("GET","/auth/tasks/"+task)["done"] is True
    assert creator.call("GET","/auth/expenses/"+expense)["amount"]==1500
    assert creator.call("GET","/auth/team/time-logs/"+time_log)["hours"]==1.5
    # Explicitly fictional showcase records; public links are placeholders, not certifications.
    creator.call("PUT","/auth/showcase/creator",{"published":True,"headline":"Demo content portfolio",
        "platform":"Instagram","followers":12000,"engagement":3.5,"audience":"Example lifestyle audience (fictional)",
        "services":"Product demos and short-form videos","samples":[{"title":"Example content link",
            "url":"https://example.com/","description":"Fictional demonstration link — replace with real work."}]})
    brand.call("PUT","/auth/showcase/brand",{"published":True,"business_name":"Demo Studio (fictional)",
        "overview":"Illustrative brand profile, not an actual verified business.","partnership_terms":"Disclose paid promotion.",
        "products":[{"name":"Example product (fictional)","url":"https://example.com/",
            "description":"Placeholder product for evaluator demonstration.","claims":"No verified product claims.",
            "disclosures":"All details are illustrative; no certification or approval is claimed.",
            "evidence":[{"title":"Example link — not genuine evidence","url":"https://example.com/",
                "description":"Replace with authentic published evidence.","kind":"Other"}]}]})
    creator.call("PATCH","/auth/matches/visibility",{"visible":True})
    brand.call("PATCH","/auth/matches/visibility",{"visible":True})
    matches=creator.call("GET","/auth/matches")["matches"]
    match=next(x for x in matches if x["id"]==bu["id"])
    assert "email" not in match
    assert brand.call("GET","/auth/showcase/profiles/"+cu["id"])["showcase"]["samples"]
    assert creator.call("GET","/auth/showcase/profiles/"+bu["id"])["showcase"]["products"]
    request=brand.call("POST","/auth/matches/requests",{"target_id":cu["id"],
        "message":"Interested in your demo portfolio and sample content."},201)["id"]
    creator.call("PATCH","/auth/matches/requests/"+request,{"status":"accepted"})
    accepted=next(x for x in creator.call("GET","/auth/matches")["requests"] if x["id"]==request)
    assert accepted["profile"]["email"]==be
    # Verify profile changes persist and are reflected in linked user views.
    profile=member.call("PATCH","/auth/profile",{"name":"Demo Team Member (updated)","bio":"Verified profile edit."})["user"]
    assert profile["name"]=="Demo Team Member (updated)"
    assert db.users.find_one({"_id":object_id(mu["id"])})["name"]==profile["name"]
    assert any(m["member_name"]==profile["name"] for m in creator.call("GET","/auth/team/members"))
    creator.call("PATCH","/auth/profile",{"sticky_note":"Your demo note is saved in MongoDB.","camera_view":"overview"})
    assert creator.call("GET","/auth/me")["user"]["sticky_note"]
    for role,(api,email,user) in accounts.items():
        event_body={"title":"Demo "+role+" planning session","date":today.isoformat(),"time":"14:00","category":"Meeting","notes":"Private demo calendar event."}
        event_id=api.call("POST","/auth/calendar/events",event_body,201)["id"]
        assert db.calendar_events.find_one({"_id":object_id(event_id),"owner_id":user["id"]})
        api.call("PUT","/auth/calendar/events/"+event_id,{**event_body,"time":"15:00"})
        assert api.call("GET","/auth/calendar/events/"+event_id)["time"]=="15:00"
        agenda=api.call("GET","/auth/calendar")
        assert any(e["id"]=="campaign:"+campaign and e["date"]==due for e in agenda)
        assert any(e["id"]==event_id and e["editable"] for e in agenda)
        assert any(e["id"]=="task:"+task for e in agenda)==(role!="collaborator")
        other=member if role=="creator" else creator
        other.call("GET","/auth/calendar/events/"+event_id,expect=404)
    for api,_,_ in accounts.values(): api.call("POST","/auth/logout")
    print(f"\nPASS: {sum(x[0].count for x in accounts.values())} live API requests and database checks.",flush=True)
    print("All three accounts and sample records are now saved in your MongoDB database.",flush=True)
    print("Use the printed email/password pairs above in the WEBSITE's Sign In tab.",flush=True)
    print("These disposable sample records are intentionally left in the database; existing records were not changed.",flush=True)

if __name__=="__main__":
    try: main()
    except Exception as error:
        print("\nDEMO CHECK STOPPED:",str(error) if isinstance(error,RuntimeError) else type(error).__name__,file=sys.stderr)
        print("Earlier demo records may have been created; check Atlas. The server is still running.",file=sys.stderr)
        sys.exit(1)
    finally:client.close()
