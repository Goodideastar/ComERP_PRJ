import hashlib
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..db import get_db
from ..models import Token, User

ROLES = ["老板", "销售", "采购", "仓管", "生产", "研发", "项目"]

router = APIRouter(prefix="/api/v1")


def _hash(username: str, plain: str) -> str:
    # 确定性哈希：以用户名为盐，同一密码永远得到同一 hash
    digest = hashlib.sha256()
    digest.update((username + "::" + plain).encode())
    return digest.hexdigest()


def _seed_admin(db: Session):
    if db.query(User).count() == 0:
        db.add(User(username="admin", password_hash=_hash("admin", "admin123"), name="管理员", role="老板"))
        db.commit()


def current_user(request: Request, db: Session = Depends(get_db)):
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(401, "未登录")
    tok = db.query(Token).filter_by(token=auth[7:]).first()
    if not tok:
        raise HTTPException(401, "登录已失效，请重新登录")
    user = db.get(User, tok.user_id)
    if not user:
        raise HTTPException(401, "用户不存在")
    return user


def require_role(*roles):
    """返回一个依赖：校验当前用户角色在 roles 中。"""
    def check(user: User = Depends(current_user)):
        if user.role not in roles:
            raise HTTPException(403, f"当前角色「{user.role}」无此权限")
        return user
    return check


class LoginIn(BaseModel):
    username: str
    password: str


@router.post("/auth/login")
def login(payload: LoginIn, db: Session = Depends(get_db)):
    _seed_admin(db)
    user = db.query(User).filter_by(username=payload.username).first()
    if not user or user.password_hash != _hash(user.username, payload.password):
        raise HTTPException(401, "用户名或密码错误")
    token = secrets.token_hex(24)
    db.add(Token(token=token, user_id=user.id))
    db.commit()
    return {"token": token, "user": {"id": user.id, "username": user.username, "name": user.name, "role": user.role}}


@router.get("/auth/me")
def me(user: User = Depends(current_user)):
    return {"id": user.id, "username": user.username, "name": user.name, "role": user.role}


class UserIn(BaseModel):
    username: str
    password: str
    name: str = ""
    role: str = "仓管"


@router.post("/users")
def create_user(payload: UserIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if user.role not in ("老板",):
        raise HTTPException(403, "仅老板可创建用户")
    if payload.role not in ROLES:
        raise HTTPException(400, f"角色必须是 {ROLES}")
    if db.query(User).filter_by(username=payload.username).first():
        raise HTTPException(400, "用户名已存在")
    u = User(username=payload.username, password_hash=_hash(payload.username, payload.password),
             name=payload.name or payload.username, role=payload.role)
    db.add(u)
    db.commit()
    return {"id": u.id, "username": u.username, "name": u.name, "role": u.role}


@router.get("/users")
def list_users(db: Session = Depends(get_db), user: User = Depends(current_user)):
    if user.role != "老板":
        raise HTTPException(403, "仅老板可查看用户列表")
    return [{"id": u.id, "username": u.username, "name": u.name, "role": u.role, "created_at": str(u.created_at)}
            for u in db.query(User).order_by(User.id).all()]
