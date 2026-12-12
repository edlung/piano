"""Optional, isolated read-only Apple thermal probe. Never loaded in the API process."""

import ctypes as ct
import json
import re
from collections.abc import Callable
from contextlib import suppress
from typing import Any


def function(lib: ct.CDLL, name: str, result: Any, *args: Any) -> Callable[..., Any]:
    fn = lib[name]
    fn.restype = result
    fn.argtypes = args
    return fn


ptr = ct.c_void_p
string = ct.c_char_p


def thermal() -> int | None:
    ct.CDLL("/System/Library/Frameworks/Foundation.framework/Foundation")
    objc = ct.CDLL("/usr/lib/libobjc.A.dylib")
    cls = function(objc, "objc_getClass", ptr, string)(b"NSProcessInfo")
    sel = function(objc, "sel_registerName", ptr, string)
    instance = function(objc, "objc_msgSend", ptr, ptr, ptr)(cls, sel(b"processInfo"))
    if not instance:
        return None
    return int(function(objc, "objc_msgSend", ct.c_long, ptr, ptr)(instance, sel(b"thermalState")))


def sensors() -> dict[str, float]:
    # macOS doesn't expose a stable temperature API. A missing service, symbol
    # or entitlement must never be interpreted as a zero-degree reading.
    cf = ct.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
    io = ct.CDLL("/System/Library/Frameworks/IOKit.framework/IOKit")
    utf8 = 0x08000100
    make = function(cf, "CFStringCreateWithCString", ptr, ptr, string, ct.c_uint)
    read = function(cf, "CFStringGetCString", ct.c_bool, ptr, string, ct.c_long, ct.c_uint)
    count = function(cf, "CFArrayGetCount", ct.c_long, ptr)
    get = function(cf, "CFArrayGetValueAtIndex", ptr, ptr, ct.c_long)
    product = make(None, b"Product", utf8)
    client = function(io, "IOHIDEventSystemClientCreate", ptr, ptr)(None)
    query = function(io, "IOHIDEventSystemClientCopyServices", ptr, ptr)
    prop = function(io, "IOHIDServiceClientCopyProperty", ptr, ptr, ptr)
    event = function(io, "IOHIDServiceClientCopyEvent", ptr, ptr, ct.c_int, ptr, ct.c_long)
    value = function(io, "IOHIDEventGetFloatValue", ct.c_double, ptr, ct.c_int)
    services = query(client) if client else None
    values: dict[str, float] = {}
    for index in range(count(services) if services else 0):
        service = get(services, index)
        label = prop(service, product)
        buf = ct.create_string_buffer(128)
        if not label or not read(label, buf, len(buf), utf8):
            continue
        name = buf.value.decode("utf-8", "ignore")
        if re.search(r"^(?:[pe]ACC|CPU die|Tp[0-9])", name, re.I):
            group = "cpu"
        elif re.search(r"^PMU[0-9]* tdie", name):
            group = "pmu"
        else:
            continue
        sample = event(service, 15, None, 0)
        temp = value(sample, 15 << 16) if sample else 0
        if 5 < temp < 115:
            values[group] = max(values.get(group, 0), round(temp, 1))
    return values


if __name__ == "__main__":
    data: dict[str, Any] = {"thermal": thermal()}
    with suppress(OSError, AttributeError, ValueError):
        data.update(sensors())
    print(json.dumps(data))
