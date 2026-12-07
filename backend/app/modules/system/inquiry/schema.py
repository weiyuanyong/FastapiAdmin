import re
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class InquiryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    request_id: UUID
    message: str = Field(min_length=5, max_length=2000)
    contact: str = Field(min_length=3, max_length=200)
    source_path: str = Field(default="/", max_length=300)
    website: str = Field(default="", max_length=0)

    @field_validator("contact")
    @classmethod
    def contact_single_line(cls, value: str) -> str:
        if any(ord(c) < 32 or ord(c) == 127 for c in value):
            raise ValueError("联系方式不能包含换行或控制字符")
        return value

    @field_validator("source_path")
    @classmethod
    def local_path(cls, value: str) -> str:
        if not re.fullmatch(r"/[a-zA-Z0-9/_-]*", value) or value.startswith("//"):
            raise ValueError("来源必须为站内路径")
        return value


class InquiryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    status: Literal["pending", "following", "closed"]
    note: str = Field(default="", max_length=2000)
