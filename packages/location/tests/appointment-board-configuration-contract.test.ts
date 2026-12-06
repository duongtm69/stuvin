import { describe,expect,it } from 'vitest'
import { parseAppointmentBoardCommand,readAppointmentBoardDisposition } from '../src/appointment-board.contract.ts'
import { parseBoardConfigurationCommand,parseBoardWeekWindows,readBoardConfiguration,readBoardConfigurationDisposition } from '../src/appointment-board-configuration.contract.ts'

const key='5fc61b29-f257-45bc-849f-c49a5bfdc5a2'
const fields=()=>({timezone:'Asia/Ho_Chi_Minh',isPublic:false,instructors:[{id:'teacher_a',windows:[{day:1,startMinute:540,endMinute:1020}]}],locations:[{id:'location_a',windows:[]}],services:[{id:'service_a',windows:[]}]})
const command=()=>parseBoardConfigurationCommand({commandKey:key,intent:{boardId:'board_a',expectedBoardVersion:1,expectedVersion:0,value:fields()}})
const result=()=>({boardId:'board_a',boardVersion:1,version:1,value:fields()})
describe('Board configuration contract, independent from Board v1 history',()=>{
  it('normalizes sorted assignment IDs and unioned half-open ISO weekly windows without inventing hours',()=>{
    expect(parseBoardWeekWindows([{day:2,startMinute:600,endMinute:660},{day:1,startMinute:540,endMinute:600},{day:1,startMinute:590,endMinute:700},{day:1,startMinute:700,endMinute:750}])).toEqual([{day:1,startMinute:540,endMinute:750},{day:2,startMinute:600,endMinute:660}])
    expect(parseBoardWeekWindows([])).toEqual([])
    const input={...fields(),instructors:[{id:'teacher_z',windows:[]},{id:'teacher_a',windows:[]}]},before=JSON.stringify(input)
    const parsed=parseBoardConfigurationCommand({...command(),intent:{...command().intent,value:input}})
    expect(parsed.intent.value.instructors.map(row=>row.id)).toEqual(['teacher_a','teacher_z'])
    expect(JSON.stringify(input)).toBe(before);expect(parsed.intent.value.locations[0]!.windows).toEqual([])
  })
  it.each([[{day:0,startMinute:0,endMinute:60}],[{day:8,startMinute:0,endMinute:60}],[{day:1,startMinute:60,endMinute:60}],[{day:1,startMinute:-1,endMinute:60}],[{day:1,startMinute:0,endMinute:1441}],[{day:1,startMinute:0.5,endMinute:60}],[{day:1,startMinute:0,endMinute:60,unknown:true}]])('rejects an invalid window %j',windows=>{
    expect(()=>parseBoardWeekWindows([windows])).toThrow()
  })
  it('rejects unknown fields, duplicate identities, invalid zones and stale-format selectors',()=>{
    const input=command()
    for(const raw of [{...input,unknown:true},{...input,intent:{...input.intent,expectedVersion:-1}},{...input,intent:{...input.intent,expectedBoardVersion:0}},{...input,intent:{...input.intent,value:{...fields(),timezone:'Unknown/Nowhere'}}},{...input,intent:{...input.intent,value:{...fields(),instructors:[...fields().instructors,...fields().instructors]}}}])expect(()=>parseBoardConfigurationCommand(raw)).toThrow()
  })
  it('accepts actual JSONB object key ordering while retaining canonical arrays',()=>{
    const value={services:[{windows:[],id:'service_a'}],locations:[{windows:[],id:'location_a'}],isPublic:false,instructors:[{windows:[{endMinute:1020,startMinute:540,day:1}],id:'teacher_a'}],timezone:'Asia/Ho_Chi_Minh'}
    expect(readBoardConfiguration({...result(),value})).toEqual(result())
    expect(()=>readBoardConfiguration({...result(),value:{...fields(),instructors:[{id:'teacher_a',windows:[{day:1,startMinute:540,endMinute:600},{day:1,startMinute:600,endMinute:1020}]}]}})).toThrow()
    expect(()=>readBoardConfiguration({...result(),value:{...fields(),instructors:[{id:'teacher_z',windows:[]},{id:'teacher_a',windows:[]}]}})).toThrow()
  })
  it('binds APPLIED to exact board/config versions and assignment intent',()=>{
    const input=command(),receipt={state:'APPLIED',...input,configuration:result()}
    expect(readBoardConfigurationDisposition(receipt)).toEqual(receipt)
    for(const configuration of [{...result(),version:2},{...result(),boardVersion:2},{...result(),boardId:'other'},{...result(),value:{...fields(),isPublic:true}}])expect(()=>readBoardConfigurationDisposition({...receipt,configuration})).toThrow()
  })
  it('represents UNKNOWN/CLOSED explicitly, without a fake configuration',()=>{
    expect(readBoardConfigurationDisposition({state:'UNKNOWN',commandKey:key})).toEqual({state:'UNKNOWN',commandKey:key})
    expect(readBoardConfigurationDisposition({state:'CLOSED',...command()})).toEqual({state:'CLOSED',...command()})
    expect(()=>readBoardConfigurationDisposition({state:'CLOSED',...command(),configuration:result()})).toThrow()
  })
  it('does not add configuration defaults to an existing Board v1 command or receipt',()=>{
    const old={commandKey:key,intent:{operation:'CREATE',id:'board_a',expectedVersion:0,value:{name:'STUVIN Board',slotInterval:60,color:'#123ABC',serviceIds:[]}}}
    expect(parseAppointmentBoardCommand(old)).toEqual(old)
    const receipt={state:'APPLIED',...old,board:{id:'board_a',...old.intent.value,version:1,deletedAt:null}}
    expect(readAppointmentBoardDisposition(receipt)).toEqual(receipt)
  })
})
