"""Private local preflight: ping real MongoDB and create required indexes."""
import sys

try:
    from pymongo.errors import ConfigurationError, OperationFailure, ServerSelectionTimeoutError
    from database import connect, create_indexes, db, client
    connect()
    create_indexes()
    print(f"MongoDB database '{db.name}' is reachable. Required indexes are ready.", flush=True)
    client.close()
except Exception as exc:
    print("MongoDB preflight failed. No website was started.", file=sys.stderr)
    name = type(exc).__name__
    if name == "OperationFailure":
        print("Check the Atlas database user's username/password and readWrite permission for DB_NAME.",file=sys.stderr)
    elif name == "ServerSelectionTimeoutError":
        print("MongoDB server selection timed out. Check Atlas: cluster active, current IP in IP Access List; try your hotspot if needed. Do not open access to everyone.",file=sys.stderr)
        message=str(exc).lower()
        for marker in ("certificate verify failed", "ssl handshake", "tls", "connection refused", "getaddrinfo", "timed out"):
            if marker in message: print("Detected network category:",marker,file=sys.stderr)
    elif name in ("ConfigurationError","InvalidURI","RuntimeError"):
        print("Check your existing backend/.env: MONGO_URI must be a valid MongoDB URI, and DB_NAME the correct database.",file=sys.stderr)
    else:
        print(f"Error category: {name}. Check your MongoDB configuration and installed packages.",file=sys.stderr)
    sys.exit(1)
