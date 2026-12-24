"""Small local SQLite store and PostgreSQL deployment adapter."""

import hashlib
import hmac
import json
import os
import sqlite3
from contextlib import contextmanager
from functools import lru_cache

import psycopg

from .commerce import check, key, now

URL = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL")


class StoreUnavailable(RuntimeError):
    pass


@contextmanager
def database():
    try:
        with _connection() as query:
            yield query
    except (sqlite3.Error, psycopg.Error) as exc:
        raise StoreUnavailable(
            "Cannot connect to the order database. Check the database settings and try again."
        ) from exc


@contextmanager
def _connection():
    if URL:
        db = psycopg.connect(URL, connect_timeout=8)
    else:
        if os.getenv("VERCEL"):
            raise StoreUnavailable(
                "Database missing. Configure DATABASE_URL in Vercel and redeploy."
            )
        db = sqlite3.connect(os.getenv("TWIGGY_DB", "twiggy.sqlite"), timeout=8)
    try:
        yield lambda sql, *args: db.execute(
            sql.replace("?", "%s") if URL else sql, args
        )
        db.commit()
    finally:
        db.close()


@lru_cache
def initialize():
    with database() as q:
        q(
            "CREATE TABLE IF NOT EXISTS genie_users(uid TEXT PRIMARY KEY,email TEXT UNIQUE,salt TEXT,secret TEXT,state TEXT NOT NULL,rev INTEGER DEFAULT 0)"
        )
        q(
            "CREATE TABLE IF NOT EXISTS genie_tokens(digest TEXT PRIMARY KEY,uid TEXT REFERENCES genie_users(uid),expires BIGINT NOT NULL)"
        )
        q(
            "CREATE TABLE IF NOT EXISTS genie_invites(digest TEXT PRIMARY KEY,uid TEXT REFERENCES genie_users(uid),expires BIGINT NOT NULL)"
        )


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def password_hash(password, salt):
    return hashlib.scrypt(
        password.encode(), salt=salt.encode(), n=16384, r=8, p=1
    ).hex()


def session(profile=None, email=None, password=None):
    initialize()
    with database() as q:
        if profile:
            uid, salt = key(), key()
            state = {"profile": profile, "items": {}, "orders": []}
            secret = password_hash(password, salt) if email else None
            created = q(
                "INSERT INTO genie_users(uid,email,salt,secret,state) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
                uid,
                email,
                salt,
                secret,
                json.dumps(state),
            )
            check(created.rowcount, "Email already registered.")
        else:
            row = q(
                "SELECT uid,salt,secret FROM genie_users WHERE email=?", email
            ).fetchone()
            secret = password_hash(password, row[1] if row else key())
            check(row and hmac.compare_digest(secret, row[2]), "Invalid login.")
            uid = row[0]
        token = key()
        q(
            "INSERT INTO genie_tokens VALUES(?,?,?)",
            digest(token),
            uid,
            now() + 86400000,
        )
        return {"token": token}


def logout(token):
    with database() as q:
        q("DELETE FROM genie_tokens WHERE digest=?", digest(token))


def load(token, invite=False):
    initialize()
    table = "genie_invites" if invite else "genie_tokens"
    with database() as q:
        row = q(
            f"SELECT u.uid,u.rev,u.state FROM genie_users u JOIN {table} t ON u.uid=t.uid WHERE t.digest=? AND t.expires>?",
            digest(token),
            now(),
        ).fetchone()
    if row:
        return Account(row)


class Account:
    def __init__(self, row):
        self.uid, self.rev, self.original = row
        self.state = json.loads(self.original)

    def save(self):
        data = json.dumps(self.state)
        if data == self.original:
            return
        with database() as q:
            result = q(
                "UPDATE genie_users SET state=?,rev=rev+1 WHERE uid=? AND rev=?",
                data,
                self.uid,
                self.rev,
            )
            check(result.rowcount == 1, "Cart changed. Please review again.")
            if self.state.get("group") != json.loads(self.original).get("group"):
                q("DELETE FROM genie_invites WHERE uid=?", self.uid)
                if self.state.get("group"):
                    q(
                        "INSERT INTO genie_invites VALUES(?,?,?)",
                        self.state["group"],
                        self.uid,
                        now() + 1800000,
                    )
        self.original = data
        self.rev += 1
