"""Read-only checks. No redirects, proxy, response logging or persistent credentials."""
import hashlib
import http.client
import json
import os
from pathlib import Path

PRICE = 'price_1UndhBIcxIrtGLMuQpPtdw4Y'
PRODUCT = 'prod_VpIHaZjMQZ2oU5'
DIGEST = '3b067143a1a87f967648e8234f3fcd0b'


def get(key, path):
    token = os.environ[key]
    headers = {'Authorization': 'Bearer ' + token}
    if key == 'DB':
        host = 'yzlxcfncdtojajlhihap.supabase.co'
        headers['apikey'] = token
    else:
        host = 'api.stripe.com'
        if not token.startswith('rk_live_'):
            raise ValueError()
    conn = http.client.HTTPSConnection(host, timeout=10)
    try:
        conn.request('GET', path, headers=headers)
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError()
        return json.loads(response.read())
    finally:
        conn.close()


def retention():
    if get('RET', '/v1/account')['id'] != 'acct_1Ua8RjIcxIrtGLMu':
        return False
    # No customer details requested. Use only the list envelope.
    return get('RET', '/v1/subscriptions?status=all&created%5Blt%5D=1&limit=1')['object'] == 'list'


def monitor():
    p = get('MON', '/v1/prices/' + PRICE)
    return (p['id'] == PRICE and p['product'] == PRODUCT and p['active'] and
            p['livemode'] and p['unit_amount'] == 4980 and p['currency'] == 'jpy'
            and p['tax_behavior'] == 'inclusive' and p['recurring']['interval'] == 'month'
            and p['recurring']['interval_count'] == 1)


def main():
    checks = {
        'retention stopped': lambda: os.environ['STOP_RET'] == 'true',
        'monitor stopped': lambda: os.environ['STOP_MON'] == 'true',
        'product': lambda: os.environ['PRODUCT_MATCH'] == 'true',
        'price': lambda: os.environ['PRICE_MATCH'] == 'true',
        'LP': lambda: os.environ['LP_MATCH'] == 'true' and
        hashlib.md5(get('DB', '/rest/v1/orxelia_proposals?id=eq.151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0&select=lp:brief-%3E%3Eproduct_page_html')[0]['lp'].encode()).hexdigest() == DIGEST,
        'database': lambda: get('DB', '/rest/v1/rr_retention?select=completed_at&limit=0') == [],
        'retention read': retention,
        'price read': monitor,
    }
    failed = False
    for name, check in checks.items():
        try:
            ok = bool(check())
        except Exception:
            ok = False
        print(name, 'OK' if ok else 'NG')
        failed |= not ok
    return int(failed)


if __name__ == '__main__':
    raise SystemExit(main())
