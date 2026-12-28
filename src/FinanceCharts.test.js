import React from 'react';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { Bar } from 'react-chartjs-2';
import FinanceCharts, {financeChartData,financeChartOptions} from './FinanceCharts';

jest.mock('react-chartjs-2',()=>({Bar:jest.fn(()=>null)}));

const rows=[
  {month:1,label:'Jan',paid:10000,expected:20000,revenue:11000,expense:2500},
  {month:2,label:'Fev',paid:0,expected:20000,revenue:0,expense:0}
];
const total={paid:10000,expected:40000,revenue:11000,expense:2500};

test('converts centavos to BRL, distinguishes forecast and preserves zero',()=>{
  const dues=financeChartData(rows,'dues',1);
  expect(dues.labels).toEqual(['Jan','Fev']);
  expect(dues.datasets[0].data).toEqual([100,0]);
  expect(dues.datasets[1]).toMatchObject({type:'line',data:[200,200],borderDash:[5,4]});
  const cash=financeChartData(rows,'cash',1);
  expect(cash.datasets[1].data).toEqual([25,0]);
  expect(cash.datasets[0].backgroundColor[0]).not.toBe(cash.datasets[1].backgroundColor[0]);
});
test('responsive chart options provide BRL tooltip and click selection',()=>{
  const onSelect=jest.fn(), options=financeChartOptions(onSelect);
  expect(options.responsive).toBe(true);
  expect(options.maintainAspectRatio).toBe(false);
  expect(options.scales.y.beginAtZero).toBe(true);
  expect(options.plugins.tooltip.callbacks.label({dataset:{label:'Receitas'},parsed:{y:25}})).toMatch(/Receitas: R\$/);
  options.onClick(null,[{index:1}]);
  expect(onSelect).toHaveBeenCalledWith(1);
});
test('displays totals and accessible table, syncs chart selection',()=>{
  const onMonthChange=jest.fn();
  render(<FinanceCharts rows={rows} total={total} month={1} onMonthChange={onMonthChange}/>);
  const dues=screen.getByRole('region',{name:'Mensalidades · previsto x pago'});
  const cash=screen.getByRole('region',{name:'Fluxo de caixa · entradas e saídas'});
  expect(within(dues).getByText('25% arrecadado')).toBeInTheDocument();
  expect(within(cash).getByText('Superávit')).toBeInTheDocument();
  fireEvent.click(within(dues).getByText('Valores por mês'));
  fireEvent.click(within(dues).getByRole('button',{name:'Selecionar Fev'}));
  expect(onMonthChange).toHaveBeenCalledWith(2);
  Bar.mock.calls[0][0].options.onClick(null,[{index:1}]);
  expect(onMonthChange).toHaveBeenLastCalledWith(2);
});
test('shows empty state without inventing bars or balances',()=>{
  const zero=rows.map(r=>({...r,paid:0,expected:0,revenue:0,expense:0}));
  render(<FinanceCharts rows={zero} total={{paid:0,expected:0,revenue:0,expense:0}} month={1} onMonthChange={()=>{}}/>);
  expect(screen.getAllByText('Sem valores registrados no ano')).toHaveLength(2);
});
