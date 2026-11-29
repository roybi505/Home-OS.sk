"""Run against wrangler dev on 8799 with API_token_telgram_bot=unit-test-placeholder."""
import hashlib
import hmac
import json
import os
import time
from urllib.parse import urlencode
from playwright.sync_api import sync_playwright

user = int(time.time_ns() // 10000)
data = {"auth_date": str(int(time.time())), "user": json.dumps({"id": user})}
secret = hmac.digest(b"WebAppData", b"unit-test-placeholder", "sha256")
data["hash"] = hmac.new(secret, "\n".join(f"{k}={v}" for k, v in sorted(data.items())).encode(), hashlib.sha256).hexdigest()
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 360, "height": 740}, locale="he-IL")
    page.route("https://telegram.org/js/telegram-web-app.js", lambda route: route.fulfill(
        content_type="application/javascript",
        body="window.Telegram={WebApp:{ready(){},expand(){},initDataUnsafe:{user:{language_code:'he'}},initData:"+json.dumps(urlencode(data))+"}};"
    ))
    page.goto("http://127.0.0.1:8799")
    page.get_by_placeholder("הוסף חלב, לחם…").fill("חלב, ביצים, עגבניות ולחם")
    page.get_by_role("button", name="הוסף", exact=True).click()
    page.get_by_role("checkbox", name="חלב").wait_for()
    assert page.locator("html").get_attribute("dir") == "rtl"
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_role("button", name="מצב קנייה").click()
    page.get_by_role("checkbox", name="חלב").click()
    page.locator(".bought").wait_for()
    page.locator("#quick-undo button").click()
    page.locator(".bought").wait_for(state="detached")
    page.get_by_role("checkbox", name="חלב").click()
    page.locator(".bought").wait_for()
    page.reload()
    page.locator(".bought").wait_for()
    page.get_by_role("button", name="היסטוריה").click()
    page.get_by_role("heading", name="נקנו לאחרונה").wait_for()
    page.get_by_role("button", name="Language").click()
    page.wait_for_selector("html[dir=ltr]")
    page.set_viewport_size({"width": 1280, "height": 800})
    page.get_by_role("button", name="List", exact=True).click()
    assert page.get_by_role("checkbox").count() == 4
    page.goto("http://127.0.0.1:8799/?mode=shop")
    page.get_by_role("heading", name="Shopping mode",exact=True).wait_for()
    page.get_by_role("button",name="Settings",exact=True).click()
    page.get_by_text("💬 Chat commands").click()
    page.get_by_text("/languages",exact=True).wait_for()
    browser.close()
print("Passed mobile RTL add, shopping mode, purchase, persistence, history, language switch and desktop list")
