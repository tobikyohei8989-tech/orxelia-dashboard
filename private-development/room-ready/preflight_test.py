from unittest.mock import patch
import contextlib
import io
import os
import preflight as p


def mock_get(key, path):
    if key == 'DB':
        return []
    if key == 'RET':
        if path.endswith('/account'):
            return {'id': 'acct_1Ua8RjIcxIrtGLMu'}
        return {'object': 'list'}
    return dict(id=p.PRICE, product=p.PRODUCT, active=True, livemode=True,
                unit_amount=4980, currency='jpy', tax_behavior='inclusive',
                recurring=dict(interval='month', interval_count=1))


flags = ['STOP_RET', 'STOP_MON', 'PRODUCT_MATCH', 'PRICE_MATCH', 'LP_MATCH']
for bad in [None, *flags, 'DB', 'RET', 'MON']:
    def read(key, path):
        if bad == key:
            raise PermissionError('do-not-print')
        return mock_get(key, path)

    output = io.StringIO()
    with patch.dict(os.environ, {k: 'true' for k in flags if k != bad}, clear=True), \
            patch.object(p, 'get', read), contextlib.redirect_stdout(output):
        assert p.main() == int(bad is not None)
    assert 'do-not-print' not in output.getvalue()
    assert output.getvalue().count('NG') == int(bad is not None)
print('9 preflight scenarios passed')
