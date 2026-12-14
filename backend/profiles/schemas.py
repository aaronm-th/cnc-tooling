from ninja import Field, Schema


class ProfileIn(Schema):
    name: str = Field(..., min_length=1, max_length=100)
    short: str = Field(..., min_length=1, max_length=4)
    color: str = Field('#2563eb', max_length=20)


class ProfileOut(Schema):
    id: int
    name: str
    short: str
    color: str
