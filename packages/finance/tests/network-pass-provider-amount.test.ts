/** Pure arithmetic declarations below are fixtures, not provider capabilities or external payment evidence. */
import {createHash} from 'node:crypto'
import {describe,it,expect} from 'vitest'
import {createDeclaredIntegerAmountConverter,createKnownNetworkAmountConverter,assertRefundWithinCaptured,type DeclaredIntegerPolicy,type RecordedNetworkAmount,type KnownNetworkAmountPolicy} from '../src/network-pass-provider-amount.js'
import {NETWORK_PURCHASE_CURRENCY_SCALES,NETWORK_PURCHASE_CURRENCY_REGISTRY_SHA256,NETWORK_PURCHASE_CURRENCY_REGISTRY_VERSION} from '../src/network-pass-provider-currency-registry-v1.js'

const policy=(patch:Partial<DeclaredIntegerPolicy>={}):DeclaredIntegerPolicy=>({kind:'EXACT_INTEGER_V1',policyId:'STUVIN_DECLARED_ARITHMETIC_FIXTURE',version:1,operation:'CHARGE',currency:'USD',requestExponent:2,quantumUnits:'1',minimumUnits:'0',maximumUnits:'9999999999999999999',...patch})
const money=(amount='12.3400',currency='USD',scale=2):RecordedNetworkAmount=>({registryVersion:1,currency,scale,amount})
const code=(value:string)=>expect.objectContaining({code:value})

describe('STUVIN immutable official C3 precision source',()=>{
 it('preserves the entire canonical registry, independently of display formatting',()=>{
  expect(NETWORK_PURCHASE_CURRENCY_REGISTRY_VERSION).toBe(1)
  expect(Object.keys(NETWORK_PURCHASE_CURRENCY_SCALES)).toHaveLength(165)
  expect(createHash('sha256').update(JSON.stringify(NETWORK_PURCHASE_CURRENCY_SCALES)).digest('hex')).toBe('3f6a5542d5137fde3e43ea89fe9931507cf36f580b08006987367989180cd11b')
  expect(NETWORK_PURCHASE_CURRENCY_REGISTRY_SHA256).toBe('3f6a5542d5137fde3e43ea89fe9931507cf36f580b08006987367989180cd11b')
 })
 it.each([['MGA',2,'1.2300','123'],['IQD',3,'1.2340','1234'],['CLF',4,'1.2345','12345']] as const)('roundtrips official %s financial precision rather than shared Money defaults', (currency,scale,amount,units)=>{
  const converter=createDeclaredIntegerAmountConverter(policy({currency,requestExponent:scale})),recorded=money(amount,currency,scale),encoded=converter.encode(recorded)
  expect(encoded.units).toBe(units);expect(converter.decode(encoded)).toEqual(recorded)
 })
 it.each(['ZZZ','usd','USD ','XAU','BGN'])('rejects unrecognized frozen registry code %s without default2',currency=>{
  expect(()=>createDeclaredIntegerAmountConverter(policy({currency}))).toThrowError(code('AMOUNT_CURRENCY_UNRECOGNIZED'))
 })
})
describe('STUVIN exact declared arithmetic policy',()=>{
 it('keeps policy version/operation/registry/currency/exponent and exact units correlated',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy()),encoded=converter.encode(money())
  expect(encoded).toEqual({policyId:'STUVIN_DECLARED_ARITHMETIC_FIXTURE',policyVersion:1,operation:'CHARGE',registryVersion:1,currency:'USD',recordedScale:2,requestExponent:2,units:'1234'})
  expect(converter.decode(encoded)).toEqual(money());expect(converter.toSafeSdkInteger(encoded)).toBe(1234)
 })
 it('keeps ISO scale separate from a declared request exponent and required quantum',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy({requestExponent:3,quantumUnits:'10'})),encoded=converter.encode(money())
  expect(encoded.units).toBe('12340');expect(converter.decode(encoded)).toEqual(money())
  expect(()=>converter.decode({...encoded,units:'12341'})).toThrowError()
 })
 it('does not silently round a recorded amount into a coarser request exponent',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy({currency:'CLF',requestExponent:2}))
  expect(()=>converter.encode(money('1.2345','CLF',4))).toThrowError(code('AMOUNT_PRECISION_LOSS'))
 })
 it('rejects quantum division loss in both conversion directions',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy({quantumUnits:'5'})),encoded=converter.encode(money('1.2500'))
  expect(()=>converter.encode(money('1.2300'))).toThrowError(code('AMOUNT_QUANTUM_MISMATCH'))
  expect(()=>converter.decode({...encoded,units:'123'})).toThrowError(code('AMOUNT_QUANTUM_MISMATCH'))
 })
 it.each(['-1.0000','-0.0000','1','1.2','01.0000','+1.0000','1e2','NaN','Infinity',' 1.0000','1000000000000000.0000'])('rejects noncanonical recorded amount %s',amount=>{
  expect(()=>createDeclaredIntegerAmountConverter(policy()).encode(money(amount))).toThrowError()
 })
 it('rejects a canonical string whose fraction exceeds the actual frozen currency scale',()=>{
  expect(()=>createDeclaredIntegerAmountConverter(policy()).encode(money('1.2340'))).toThrowError(code('AMOUNT_PRECISION_LOSS'))
 })
 it('rejects wrong recorded registry/scale/currency instead of trusting their labels',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy())
  expect(()=>converter.encode({...money(),registryVersion:2} as unknown as RecordedNetworkAmount)).toThrowError(code('AMOUNT_REGISTRY_MISMATCH'))
  expect(()=>converter.encode({...money(),scale:0})).toThrowError(code('AMOUNT_SCALE_MISMATCH'))
  expect(()=>converter.encode(money('1.0000','VND',0))).toThrowError(code('AMOUNT_POLICY_MISMATCH'))
 })
 it.each(['-1','01','1.0','1e2','NaN','9007199254740992.0','10000000000000000000'])('rejects noncanonical provider integer %s',units=>{
  const converter=createDeclaredIntegerAmountConverter(policy()),encoded=converter.encode(money())
  expect(()=>converter.decode({...encoded,units})).toThrowError()
 })
 it('rejects wrong policy/operation/registry/currency/exponent before reverse conversion',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy()),encoded=converter.encode(money())
  for(const patch of [{policyId:'OTHER'},{policyVersion:2},{operation:'PAYOUT'},{registryVersion:2},{currency:'VND',recordedScale:0},{requestExponent:0}])expect(()=>converter.decode({...encoded,...patch} as typeof encoded)).toThrowError()
 })
 it('enforces explicit minimum/maximum inclusively without widening amounts',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy({minimumUnits:'100',maximumUnits:'200'}))
  expect(converter.encode(money('1.0000')).units).toBe('100');expect(converter.encode(money('2.0000')).units).toBe('200')
  expect(()=>converter.encode(money('0.9900'))).toThrowError(code('AMOUNT_OUT_OF_RANGE'));expect(()=>converter.encode(money('2.0100'))).toThrowError(code('AMOUNT_OUT_OF_RANGE'))
 })
 it('handles the full recorded Decimal19,4 range exactly as strings and rejects unsafe SDK numbers',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy({currency:'CLF',requestExponent:4})),recorded=money('999999999999999.9999','CLF',4),encoded=converter.encode(recorded)
  expect(encoded.units).toBe('9999999999999999999');expect(converter.decode(encoded)).toEqual(recorded)
  expect(()=>converter.toSafeSdkInteger(encoded)).toThrowError(code('AMOUNT_UNSAFE_SDK_INTEGER'))
 })
 it('permits exactly MAX_SAFE_INTEGER at the final SDK boundary and rejects one more',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy({currency:'CLF',requestExponent:4})),safe=converter.encode(money('900719925474.0991','CLF',4)),unsafe=converter.encode(money('900719925474.0992','CLF',4))
  expect(converter.toSafeSdkInteger(safe)).toBe(Number.MAX_SAFE_INTEGER);expect(()=>converter.toSafeSdkInteger(unsafe)).toThrowError(code('AMOUNT_UNSAFE_SDK_INTEGER'))
 })
 it('rejects reverse overflow and reverse fractional commercial currency',()=>{
  const converter=createDeclaredIntegerAmountConverter(policy({currency:'VND',requestExponent:0})),encoded=converter.encode(money('1.0000','VND',0))
  expect(()=>converter.decode({...encoded,units:'1000000000000000'})).toThrowError(code('AMOUNT_OUT_OF_RANGE'))
  const fractional=createDeclaredIntegerAmountConverter(policy({currency:'VND',requestExponent:2})),whole=fractional.encode(money('1.0000','VND',0))
  expect(()=>fractional.decode({...whole,units:'101'})).toThrowError(code('AMOUNT_PRECISION_LOSS'))
 })
 it('validates policy format/version/bounds/quantum and does not infer missing policy',()=>{
  for(const patch of [{kind:'OTHER'},{version:2},{requestExponent:-1},{requestExponent:5},{quantumUnits:'0'},{minimumUnits:'3',maximumUnits:'2'},{maximumUnits:'0'},{minimumUnits:'5',maximumUnits:'6',quantumUnits:'4'}])expect(()=>createDeclaredIntegerAmountConverter({...policy(),...patch} as DeclaredIntegerPolicy)).toThrowError()
  expect(()=>createDeclaredIntegerAmountConverter(undefined as unknown as DeclaredIntegerPolicy)).toThrowError()
 })
 it('snapshots policy values so caller mutation cannot change financial conversion later',()=>{
  const declaration=policy(),converter=createDeclaredIntegerAmountConverter(declaration),encoded=converter.encode(money())
  declaration.currency='VND';declaration.maximumUnits='1';declaration.quantumUnits='9'
  expect(converter.encode(money())).toEqual(encoded);expect(Object.isFrozen(converter)).toBe(true);expect(Object.isFrozen(encoded)).toBe(true)
 })
})
describe('STUVIN refund arithmetic, separate from refund execution',()=>{
 it('checks partial and full refund ceilings in the exact same original unit domain',()=>{
  const capture=createDeclaredIntegerAmountConverter(policy()).encode(money('10.0000')),refund=createDeclaredIntegerAmountConverter(policy({operation:'REFUND'}))
  expect(()=>assertRefundWithinCaptured(refund.encode(money('3.2500')),capture)).not.toThrow()
  expect(()=>assertRefundWithinCaptured(refund.encode(money('10.0000')),capture)).not.toThrow()
  expect(()=>assertRefundWithinCaptured(refund.encode(money('10.0100')),capture)).toThrowError(code('AMOUNT_REFUND_EXCEEDS_CAPTURE'))
  expect(()=>assertRefundWithinCaptured(refund.encode(money('0.0000')),capture)).toThrowError(code('AMOUNT_REFUND_EXCEEDS_CAPTURE'))
 })
 it('cannot mix operation, currency, policy version or request exponent for a refund ceiling',()=>{
  const capture=createDeclaredIntegerAmountConverter(policy()).encode(money('10.0000')),refund=createDeclaredIntegerAmountConverter(policy({operation:'REFUND'})).encode(money('1.0000'))
  for(const changed of [{...capture,operation:'PAYOUT'},{...capture,currency:'MGA'},{...capture,policyId:'OTHER'},{...capture,requestExponent:3}])expect(()=>assertRefundWithinCaptured(refund,changed as typeof capture)).toThrowError()
 })
})
describe('STUVIN current known connector boundary',()=>{
 it.each(['SEPAY_VND_RECEIPT_V1','SEPAY_VND_INSTRUCTIONS_V1'] as const)('supports only positive exact VND for %s',name=>{
  const converter=createKnownNetworkAmountConverter(name),recorded=money('123456.0000','VND',0),encoded=converter.encode(recorded)
  expect(encoded.units).toBe('123456');expect(converter.decode(encoded)).toEqual(recorded);expect(converter.toSafeSdkInteger(encoded)).toBe(123456)
  expect(()=>converter.encode(money('0.0000','VND',0))).toThrowError(code('AMOUNT_OUT_OF_RANGE'))
  expect(()=>converter.encode(money('1.2300','USD',2))).toThrowError(code('AMOUNT_POLICY_MISMATCH'))
  expect(()=>converter.encode(money('1.0001','VND',0))).toThrowError(code('AMOUNT_PRECISION_LOSS'))
 })
 it.each(['STRIPE_ONE_OFF_V1','SEPAY_VND_REFUND_V1','SEPAY_VND_PAYOUT_V1','UNKNOWN',''])('does not advertise unavailable provider/operation %s',name=>{
  expect(()=>createKnownNetworkAmountConverter(name as KnownNetworkAmountPolicy)).toThrowError(code('AMOUNT_PROVIDER_UNAVAILABLE'))
 })
})
