from fastapi import APIRouter

from hellolib import GREETING  # the plug's own package (the plug folder is on sys.path)

router = APIRouter()


@router.get("/")
def hello() -> dict:
    return {"hello": "plug"}


@router.get("/greeting")
def greeting() -> dict:
    return {"greeting": GREETING}
