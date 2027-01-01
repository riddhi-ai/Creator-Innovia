"""Owner-edited portfolios and brand evidence. No automated authenticity claims."""
from datetime import datetime, timezone
import re
from urllib.parse import urlsplit
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, field_validator, model_validator
from auth import require_user, check_origin, http_host
from database import db, object_id
from models import InputModel

router = APIRouter(prefix="/auth/showcase", tags=["Portfolio and brand transparency"],
                   dependencies=[Depends(check_origin)])


def participant(user=Depends(require_user)):
    if user["role"] not in ("creator", "collaborator"):
        raise HTTPException(403, "Showcases are for creators and collaborators.")
    return user


def public_url(value):
    if not isinstance(value, str):
        return value
    value = value.strip()
    if not value:
        return value
    try:
        u = urlsplit(value)
        if (u.scheme != "https" or not u.hostname or u.username or u.password
                or u.port not in (None, 443) or re.search(r"[\s\\\x00-\x1f\x7f]", value)
                or not re.fullmatch(r"(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,63}", u.hostname)):
            raise ValueError()
    except ValueError:
        raise ValueError("Use a public HTTPS link without credentials or a custom port.")
    return value


class LinkItem(InputModel):
    title: str = Field(min_length=2, max_length=100)
    url: str = Field(min_length=9, max_length=500)
    description: str = Field(default="", max_length=300)

    @field_validator("title", "description", mode="before")
    @classmethod
    def trim(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("url", mode="before")
    @classmethod
    def validate_url(cls, v):
        return public_url(v)


class Evidence(LinkItem):
    kind: Literal["Product information", "Independent review", "Test report", "Official register", "Policy", "Other"]


class Product(InputModel):
    name: str = Field(min_length=2, max_length=100)
    url: str = Field(min_length=9, max_length=500)
    description: str = Field(default="", max_length=500)
    claims: str = Field(default="", max_length=700)
    disclosures: str = Field(default="", max_length=700)
    evidence: list[Evidence] = Field(default_factory=list, max_length=4)

    @field_validator("name", "description", "claims", "disclosures", mode="before")
    @classmethod
    def trim(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("url", mode="before")
    @classmethod
    def validate_url(cls, v):
        return public_url(v)


class CreatorPortfolio(InputModel):
    published: bool = Field(default=False, strict=True)
    headline: str = Field(default="", max_length=120)
    platform: str = Field(default="", max_length=60)
    followers: Optional[int] = Field(default=None, ge=0, le=2_000_000_000, strict=True)
    engagement: Optional[float] = Field(default=None, ge=0, le=100, allow_inf_nan=False)
    audience: str = Field(default="", max_length=400)
    services: str = Field(default="", max_length=400)
    samples: list[LinkItem] = Field(default_factory=list, max_length=6)

    @field_validator("headline", "platform", "audience", "services", mode="before")
    @classmethod
    def trim(cls, v):
        return v.strip() if isinstance(v, str) else v

    @model_validator(mode="after")
    def publish_requirements(self):
        if self.published and (not self.headline or not self.platform or not self.samples):
            raise ValueError("To publish, enter a headline, platform and at least one work sample.")
        return self


class BrandTransparency(InputModel):
    published: bool = Field(default=False, strict=True)
    business_name: str = Field(default="", max_length=120)
    overview: str = Field(default="", max_length=700)
    registration_link: str = Field(default="", max_length=500)
    support_link: str = Field(default="", max_length=500)
    partnership_terms: str = Field(default="", max_length=500)
    products: list[Product] = Field(default_factory=list, max_length=5)

    @field_validator("business_name", "overview", "partnership_terms", mode="before")
    @classmethod
    def trim(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("registration_link", "support_link", mode="before")
    @classmethod
    def validate_url(cls, v):
        return public_url(v)

    @model_validator(mode="after")
    def publish_requirements(self):
        if self.published and (not self.business_name or not self.products):
            raise ValueError("To publish, enter a business name and at least one product with its official link.")
        return self


def account_showcase(account):
    model = CreatorPortfolio if account["role"] == "creator" else BrandTransparency
    # Only explicitly modeled fields are ever sent; no account secrets.
    return model.model_validate(account.get("showcase") or {}).model_dump(mode="json")


def summary(account):
    if account["role"] not in ("creator", "collaborator"):
        return {"published": False}
    data = account_showcase(account)
    if not data["published"]:
        return {"published": False}
    creator = account["role"] == "creator"
    return {"published": True, "headline": data["headline"] if creator else data["business_name"],
            "count": len(data["samples"] if creator else data["products"])}


def mutually_visible(viewer, target):
    return (viewer.get("discoverable") and target.get("discoverable")
            and viewer["niche"] == target["niche"])


def shared_campaign(viewer, target):
    creator, brand = (viewer, target) if viewer["role"] == "creator" else (target, viewer)
    return db.collaborations.find_one({"owner_id": str(creator["_id"]),
                                       "collaborator_id": str(brand["_id"])}, {"_id": 1}) is not None


def relationship(viewer, target):
    a, b = str(viewer["_id"]), str(target["_id"])
    return db.match_requests.find_one({"$or":[{"sender_id":a,"recipient_id":b},
                                              {"sender_id":b,"recipient_id":a}]})


def detail(viewer, target, own=False):
    data = account_showcase(target)
    published = data["published"]
    result = {"id": str(target["_id"]), "name": target["name"], "role": target["role"],
              "niche": target["niche"], "published": published,
              "email_verified": bool(target.get("email_verified_at")),
              "can_connect": False, "showcase": data if own or published else None}
    if own or published:
        result["bio"] = target.get("bio", "")
        result["channel"] = target.get("role_proof", "")
        if target["role"] == "collaborator":
            result["domain_matches_email"] = bool(http_host(target.get("role_proof", "")) and
                 http_host(target.get("role_proof", "")) == target["email"].split("@")[-1])
    if not own:
        rel = relationship(viewer, target)
        result["can_connect"] = bool(mutually_visible(viewer, target) and not rel)
        if rel and rel["status"] == "accepted":
            result["email"] = target["email"]
    return result


@router.get("/me")
def own_showcase(user=Depends(participant)):
    account = db.users.find_one({"_id": object_id(user["id"])})
    return detail(account, account, own=True)


# Separate role-specific routes to keep documentation and validation clear.
@router.put("/creator")
def save_creator(data: CreatorPortfolio, user=Depends(participant)):
    if user["role"] != "creator":
        raise HTTPException(403, "Only creators can edit a creator portfolio.")
    db.users.update_one({"_id": object_id(user["id"])},
                        {"$set":{"showcase": data.model_dump(mode="json"),
                                 "showcase_updated_at": datetime.now(timezone.utc)}})
    return {"message": "Creator portfolio saved"}


@router.put("/brand")
def save_brand(data: BrandTransparency, user=Depends(participant)):
    if user["role"] != "collaborator":
        raise HTTPException(403, "Only collaborators can edit brand transparency.")
    db.users.update_one({"_id": object_id(user["id"])},
                        {"$set":{"showcase": data.model_dump(mode="json"),
                                 "showcase_updated_at": datetime.now(timezone.utc)}})
    return {"message": "Brand and product profile saved"}


@router.get("/profiles/{target_id}")
def read_profile(target_id: str, user=Depends(participant)):
    viewer = db.users.find_one({"_id": object_id(user["id"])})
    target = db.users.find_one({"_id": object_id(target_id)})
    if not target or target["role"] not in ("creator","collaborator") or target["role"] == user["role"]:
        raise HTTPException(404, "Profile not available.")
    rel = relationship(viewer, target)
    if not (mutually_visible(viewer, target) or (rel and rel["status"] in ("pending","accepted"))
            or shared_campaign(viewer, target)):
        raise HTTPException(404, "Profile not available.")
    return detail(viewer, target)
