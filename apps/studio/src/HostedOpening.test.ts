import {expect, it} from "vite-plus/test";
import {openingProposal} from "./HostedOpening";

it("keeps a hosted opening within its wall and binds the change to the original revision",()=>{
 const source={id:"opening1",revision:"abc",offset:0,limit:12};
 expect(openingProposal(source,5)).toEqual({...source,type:"opening.propose.v1",next:5});
 for(const value of [0,13,-13,NaN,1.2])expect(()=>openingProposal(source,value)).toThrow();
});
