"""Run from your existing backend folder. This CLI is not a web route."""
import argparse
import sys

from database import connect, create_indexes, client
from invitations import issue_invitation
from models import normalize_email

def main():
    parser=argparse.ArgumentParser(description="Create private enrollment codes for Creator Innovia.")
    sub=parser.add_subparsers(dest="command",required=True)
    invite=sub.add_parser("invite",help="Issue a single-use code to an email and role.")
    invite.add_argument("role",choices=["member"])
    invite.add_argument("email")
    args=parser.parse_args()
    try:
        connect()
        create_indexes()
        email=normalize_email(args.email)
        code=issue_invitation(email,args.role)
        print(f"Role: {args.role}\nEmail: {email}\nPrivate team invitation: {code}\nExpires: 24 hours; single use. Email verification is also required.")
    except Exception as exc:
        # Never echo connection strings or credentials on failures.
        print("Could not create invitation. Check backend/.env, Atlas network access, and email.", file=sys.stderr)
        if isinstance(exc, ValueError): print(str(exc),file=sys.stderr)
        sys.exit(1)
    finally:
        client.close()

if __name__=="__main__":
    main()
