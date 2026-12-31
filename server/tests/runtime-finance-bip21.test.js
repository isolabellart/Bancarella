import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyOnchainRequest} from '../runtime-finance.js';
const address='bc1qsynthetic';
const order=(p)=>({paymentRequest:p,onchainBip21:p,onchainAddress:address,totalSats:500});
test('historical XPUB request preserves matching BIP21',()=>{
  for(const p of [null,'','bitcoin:'+address,'bitcoin:'+address+'?amount=0.00000500','bitcoin:'+address+'?amount=0.000005&label=Art'])
    assert.equal(legacyOnchainRequest(order(p)),true);
});
test('historical XPUB request rejects inconsistent or mixed references',()=>{
  for(const p of ['lnbcsynthetic','bitcoin:other','bitcoin:'+address+'?amount=0.00000501','bitcoin:'+address+'?lightning=lnbcsynthetic','bitcoin:'+address+'?amount=0.000005&amount=0.000005','bitcoin:'+address+'?req-extra=x','bitcoin:'+address+'#fragment'])
    assert.equal(legacyOnchainRequest(order(p)),false);
  assert.equal(legacyOnchainRequest({...order('bitcoin:'+address),onchainBip21:'bitcoin:other'}),false);
});
