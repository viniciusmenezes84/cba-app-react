import {financeReport,individualTotals} from './financeReport';
const periods=[{id:'jan',year:2027,month:1,due_date:'2027-01-10'},{id:'feb',year:2027,month:2,due_date:'2027-02-10'}];
const dues=[{period_id:'jan',amount_due:20,amount_paid:10,status:'partial'},{period_id:'feb',amount_due:20,amount_paid:0,status:'pending'},{period_id:'jan',amount_due:20,amount_paid:0,status:'exempt'}];
const finance={periods,dues,entries:[{kind:'revenue',amount:10,category:'mensalidade',occurred_on:'2027-01-10'},{kind:'revenue',amount:2.5,category:'rendimento',occurred_on:'2027-01-31'},{kind:'expense',amount:5,occurred_on:'2027-01-30'}],bankSnapshots:[{date:'2027-01-01',balance:100,opening:true},{date:'2027-01-31',balance:107.5}]};
test('separates competence from cash and excludes exemptions',()=>{const r=financeReport(finance,2027,'2027-01-31');expect(r.total).toMatchObject({expected:4000,paid:1000,overdue:1000,future:2000,revenue:1250,expense:500,yieldValue:250});expect(r.difference).toBe(0);});
test('does not fabricate opening balance',()=>{expect(financeReport({...finance,bankSnapshots:[]},2027,'2027-01-31').computed).toBeNull();});
test('member totals respect overdue vs future',()=>{expect(individualTotals(dues,periods,'2027-01-31')).toEqual({paid:1000,expected:4000,overdue:1000,future:2000});});
