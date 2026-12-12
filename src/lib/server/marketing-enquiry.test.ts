import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/marketing/enquiry/route';

const m = vi.hoisted(() => ({ rpc: vi.fn(), user: vi.fn() }));
vi.mock('@/app/api/booking-chat/user', () => ({ userClient: m.user }));
const SHOP = '11111111-2222-3333-4444-555555555555';
const KEY = '22222222-3333-4444-5555-666666666666';
const request = (body: unknown = { shopId: SHOP, requestKey: KEY, request: {kind:'bundle',tier:'PRO',amountPiastres:1} }) =>
  new Request('http://localhost/api/marketing/enquiry', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  m.user.mockResolvedValue({ uid: 'u', db: { rpc: m.rpc } });
});
describe('marketing enquiry', () => {
  it('rejects unauthenticated users', async () => {
    m.user.mockResolvedValueOnce(null);
    expect((await POST(request())).status).toBe(401);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it('rejects nonowners before creating a ticket', async () => {
    m.rpc.mockResolvedValueOnce({ data: [{id:SHOP,owner:false}], error:null });
    expect((await POST(request())).status).toBe(403);
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });
  it('uses private support intake with the recalculated amount and idempotency key', async () => {
    m.rpc.mockResolvedValueOnce({ data: [{id:SHOP,owner:true}], error:null }).mockResolvedValueOnce({ data: KEY,error:null });
    const res = await POST(request());
    expect(await res.json()).toEqual({enquiryId:KEY,estimateOnly:true});
    expect(m.rpc).toHaveBeenLastCalledWith('support_ticket_create',expect.objectContaining({p_key:KEY,p_body:expect.stringContaining('15000.00 EGP')}));
  });
  it('does not create promotion orders while activation is unavailable', async () => {
    expect((await POST(request({shopId:SHOP,requestKey:KEY,request:{kind:'promotion',packageKey:'verified'}}))).status).toBe(400);
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
