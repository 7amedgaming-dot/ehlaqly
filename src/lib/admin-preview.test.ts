import {describe,it,expect} from 'vitest';
import {previewSections} from './admin-preview';

describe('admin preview uses live plan features',()=>{
  it('does not expose marketplace in System even with stale features',()=>{
    const keys=previewSections({key:'system',tier:2,mode:'system',features:['requests','pos','queue']}).map(x=>x.k);
    expect(keys).not.toContain('requests');
    expect(keys).not.toContain('log');
    expect(keys).toContain('pos');
  });
  it('does not expose paid system tools on Basic',()=>{
    const keys=previewSections({key:'start',tier:3,mode:'simple',features:['requests','stats']}).map(x=>x.k);
    expect(keys).toContain('requests');
    expect(keys).not.toContain('pos');
    expect(keys).not.toContain('accounts');
  });
});
