#!/usr/bin/env python3
"""يتحقق أن بصمات sha256 في سياسة أمان المحتوى (index.html) تطابق السكربتات المضمّنة، ويحدّثها بـ --fix.
أي تعديل على <script> مضمّن دون تحديث البصمة يمنع تشغيله في المتصفح."""
import re, sys, hashlib, base64
p = "index.html"
s = open(p, encoding="utf-8").read()
want = ["'sha256-" + base64.b64encode(hashlib.sha256(m.encode()).digest()).decode() + "'" for m in re.findall(r"<script>(.*?)</script>", s, re.S)]
m = re.search(r'(script-src \'self\' )((?:\'sha256-[^\']+\' ?)*)', s)
have = m.group(2).split()
if have == want:
    print(f"CSP: {len(want)} بصمة مطابقة"); sys.exit(0)
if "--fix" in sys.argv:
    s = s[:m.start(2)] + " ".join(want) + " " + s[m.end(2):]
    open(p, "w", encoding="utf-8").write(s); print("CSP: حُدّثت البصمات"); sys.exit(0)
print("CSP: البصمات غير مطابقة، شغّل: python3 tools/csp_hash.py --fix"); sys.exit(1)
