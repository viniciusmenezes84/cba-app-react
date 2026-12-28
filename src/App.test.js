import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';

jest.mock('react-chartjs-2', () => ({ Bar: () => null, Doughnut: () => null, Line: () => null }));

test('mostra a entrada do Portal CBA', () => {
  render(<App />);
  expect(screen.getByRole('button', { name: 'Entrar no Portal' })).toBeInTheDocument();
});

test.each(['ADMIN', 'MEMBER', 'SUPER_ADMIN'])('menu CBA Premium mantém navegação e permissões de %s', role => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role, name: 'Atleta', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'inicio');
  const previousFetch = global.fetch;
  global.fetch = jest.fn(() => new Promise(() => {}));
  try {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Menu principal' });
    expect(nav).toHaveClass('cba-premium-sidebar');
    const menu = within(nav);
    expect(menu.getByText('PRINCIPAL')).toBeInTheDocument();
    expect(menu.getByText('PARTIDAS E EVENTOS')).toBeInTheDocument();
    expect(menu.getByText('CLUBE')).toBeInTheDocument();
    const home = menu.getByRole('button', { name: 'Início', exact: true });
    expect(home).toHaveClass('cba-premium-sidebar__item');
    expect(home).toHaveAttribute('aria-current', 'page');
    const labels = ['Presença', 'Relatórios', 'Desempenho do Atleta', 'Mesário', 'Sorteio', 'Finanças', 'Jogos', 'Eventos', 'Departamento Médico', 'Estatuto'];
    if (role !== 'MEMBER') labels.push('Hall da Fama', 'Avisos');
    else {
      expect(menu.getByRole('button', { name: 'Mesário', exact: true })).toBeInTheDocument();
      expect(menu.queryByRole('button', { name: 'Administração', exact: true })).not.toBeInTheDocument();
      expect(menu.getByRole('button', { name: 'Sorteio', exact: true })).toBeInTheDocument();
      expect(menu.queryByRole('button', { name: 'Hall da Fama', exact: true })).not.toBeInTheDocument();
    }
    for (const label of labels) {
      const item = menu.getByRole('button', { name: label, exact: true });
      expect(item).toHaveClass('cba-premium-sidebar__item');
      expect(item.querySelector('.cba-premium-sidebar__label')).toHaveTextContent(label);
      fireEvent.click(item);
      expect(item).toHaveAttribute('aria-current', 'page');
      expect(home).not.toHaveAttribute('aria-current', 'page');
    }
    fireEvent.click(home);
    expect(home).toHaveAttribute('aria-current', 'page');
    if (role !== 'MEMBER') expect(menu.getByRole('button', { name: 'Administração', exact: true })).toHaveClass('cba-premium-sidebar__admin');
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test('MEMBER abre o Mesário pelo menu sem receber acesso ao painel administrativo', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', name: 'Atleta', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'mesario');
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async (_, options) => {
    const body = JSON.parse(options.body);
    expect(body.action).toBe('getInitialAppData');
    return { ok:true, json:async()=>({result:'success',data:{
      dashboard:{ players:[{id:'atleta-1',name:'Atleta',attendance:{},dailyStats:{}}], dates:[] },
      finance:{year:2026,monthlyFee:20,paymentStatus:[]}
    }})};
  });
  try {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Mesário' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name:'Menu principal' })).toHaveTextContent('Mesário');
    expect(screen.queryByRole('button', { name:'Abrir Administração' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name:'Administração', exact:true })).not.toBeInTheDocument();
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action !== 'getAnalyticsPreference')).toHaveLength(1);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test('MEMBER abre o Sorteio sem acesso à Administração e pode selecionar atletas do elenco', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', name: 'Atleta', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'sorteio');
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async (_, options) => {
    expect(JSON.parse(options.body).action).toBe('getInitialAppData');
    return { ok:true, json:async()=>({ result:'success', data: {
      dashboard:{players:[{id:'a1',name:'Atleta Um',attendance:{}},{id:'a2',name:'Atleta Dois',attendance:{}}],dates:[]},
      finance:{}
    }}) };
  });
  try {
    render(<App />);
    expect(await screen.findByText('Monte os times em poucos toques')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:/Atleta Um/})).toBeInTheDocument();
    expect(screen.getByRole('button',{name:/Atleta Dois/})).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Administração',exact:true})).not.toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Abrir Administração'})).not.toBeInTheDocument();
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action !== 'getAnalyticsPreference')).toHaveLength(1);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test('login entra pelo gateway e carrega os painéis com a sessão recebida', async () => {
  const token = 'c'.repeat(64);
  const previousFetch = global.fetch;
  global.fetch = jest.fn((url, options) => {
    const body = JSON.parse(options.body);
    expect(url).toBe('https://vqirdswgchlcxevepamu.supabase.co/functions/v1/cba-gateway');
    if (body.action === 'loginUser') {
      expect(body.token).toBeUndefined();
      return Promise.resolve({ ok: true, json: async () => ({ status: 'approved', role: 'MEMBER', name: 'Atleta', email: 'atleta@cba.test', token }) });
    }
    expect(body).toMatchObject({ action: 'getInitialAppData', token });
    return new Promise(() => {});
  });
  try {
    render(<App />);
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'atleta@cba.test' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-de-teste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar no Portal' }));
    expect(await screen.findByText('Carregando dados na quadra...')).toBeInTheDocument();
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action !== 'getAnalyticsPreference')).toHaveLength(2);
    expect(JSON.parse(window.localStorage.getItem('cba_session_v1')).user.token).toBe(token);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
  }
});

test('administrador acessa o painel diretamente pela barra inferior', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'ADMIN', email: 'admin@cba.test', name: 'Admin', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  const previousFetch = global.fetch;
  global.fetch = jest.fn(() => new Promise(() => {}));
  try {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Administração' }));
    expect(await screen.findByRole('dialog', { name: 'Administração' })).toBeInTheDocument();
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
  }
});

test('uma falha inicial oferece nova tentativa', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', email: 'atleta@cba.test', name: 'Atleta', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  const previousFetch = global.fetch;
  global.fetch = jest.fn().mockRejectedValueOnce(new Error('Conexão indisponível'))
    .mockImplementation(() => new Promise(() => {}));
  try {
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o portal');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action !== 'getAnalyticsPreference')).toHaveLength(2);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
  }
});

test('o painel de presença usa os dados iniciais sem repetir a consulta', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', email: 'atleta@cba.test', name: 'Atleta', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'presenca');
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: { dashboard: { players: [], dates: [] }, finance: {} } }) }));
  try {
    render(<App />);
    expect(await screen.findByText(/Visão do elenco em/)).toBeInTheDocument();
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action !== 'getAnalyticsPreference')).toHaveLength(1);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test('Departamento Médico abre diretamente e preserva a restrição dos detalhes', async () => {
  const token = 'sessao-medica-de-teste';
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', email: 'atleta@cba.test', name: 'Atleta', token }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'dm');
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async (url, options) => {
    const body = JSON.parse(options.body);
    expect(body.token).toBe(token);
    if (body.action === 'getInitialAppData') {
      expect(url).toContain('/cba-gateway');
      return { ok: true, json: async () => ({ data: { dashboard: { players: [], dates: [] }, finance: {} } }) };
    }
    expect(url).toContain('/cba-medical');
    expect(body.action).toBe('bootstrap');
    return { ok: true, json: async () => ({ isAdmin: false, athletes: [], records: [{
      id: 'restrito-1', playerName: 'Outro Atleta', status: 'Fisioterapia', canViewDetails: false
    }] }) };
  });
  try {
    const { container } = render(<App />);
    expect(await screen.findByText('Disponibilidade do elenco')).toBeInTheDocument();
    expect(screen.getByText('Outro Atleta')).toBeInTheDocument();
    expect(screen.getByText('Detalhes médicos restritos. Status operacional disponível.')).toBeInTheDocument();
    expect(screen.queryByText('Entorse no Tornozelo Direito')).not.toBeInTheDocument();
    expect(container.querySelector('[data-dm-dashboard-v2]')).toBeNull();
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action !== 'getAnalyticsPreference')).toHaveLength(2);
    fireEvent.click(screen.getByText('Outro Atleta'));
    expect(screen.getByText(/Por privacidade, você pode ver apenas o status operacional/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dar alta' })).not.toBeInTheDocument();
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test('Mesário recupera a sessão antiga, mantém o placar e atualiza os dados após salvar', async () => {
  const token = 'sessao-mesario-de-teste';
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'ADMIN', email: 'admin@cba.test', name: 'Admin', token }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'mesario');
  window.localStorage.setItem('cba_mesario_backup', JSON.stringify({
    date: '2026-09-29', isLive: false, teamBlack: ['Atleta Um'], teamGreen: ['Atleta Dois'], dayStats: {}, matchStats: {}
  }));
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async (url, options) => {
    const body = JSON.parse(options.body);
    expect(url).toContain('/cba-gateway');
    expect(body.token).toBe(token);
    if (body.action === 'saveMatchStats') {
      expect(body.date).toBe('2026-09-29');
      expect(body.stats).toEqual(expect.arrayContaining([
        expect.objectContaining({ playerName: 'Atleta Um', pts2: 1, pts3: 0 })
      ]));
      expect(body.sessionKey).toMatch(/^\d{10,16}$/);
      expect(body.matches).toEqual([expect.objectContaining({
        number: 1, blackScore: 2, greenScore: 0, winner: 'black',
        playerStats: expect.objectContaining({ 'Atleta Um': expect.objectContaining({ pts2: 1 }) })
      })]);
      return { ok: true, json: async () => ({ result: 'success' }) };
    }
    if (body.action === 'getInitialAppData') return { ok: true, json: async () => ({ data: {
      dashboard: { players: [{ name: 'Atleta Um', attendance: {} }, { name: 'Atleta Dois', attendance: {} }], dates: [] }, finance: {}
    } }) };
    return { ok: true, json: async () => ({ result: 'success' }) };
  });
  try {
    render(<App />);
    expect(await screen.findByText('Sessão não encerrada encontrada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar sessão' }));
    expect(window.localStorage.getItem('cba_mesario_backup')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ir para a quadra' }));
    const card = screen.getByText('Atleta Um').closest('.rounded-2xl');
    fireEvent.click(within(card).getByRole('button', { name: /\+2/ }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('cba_mesario_backup_v2')).matchStats['Atleta Um'].pts2).toBe(1));
    fireEvent.click(screen.getAllByRole('button', { name: 'Presença' }).at(-1));
    await waitFor(() => expect(screen.queryByText('Mesa digital CBA')).not.toBeInTheDocument());
    fireEvent.click(screen.getByTitle('Mesário'));
    expect(await screen.findByText('Sessão não encerrada encontrada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar sessão' }));
    expect(screen.getByRole('button', { name: /\+2 1/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar partida' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar resultado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar sessão' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar súmula' }));
    expect(await screen.findByText('Súmula salva')).toBeInTheDocument();
    expect(window.localStorage.getItem('cba_mesario_backup_v2')).toBeNull();
    await waitFor(() => expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action === 'getInitialAppData')).toHaveLength(2));
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action === 'saveMatchStats')).toHaveLength(1);
  } finally {
    global.fetch = previousFetch;
    ['cba_session_v1', 'cba_last_tab_v1', 'cba_mesario_backup', 'cba_mesario_backup_v2'].forEach(key => window.localStorage.removeItem(key));
  }
}, 15000);

test('menu móvel do ADMIN abre o Sorteio diretamente e usa os dados iniciais', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'ADMIN', email: 'admin@cba.test', name: 'Admin', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    data: { dashboard: { players: [{ name: 'Atleta Teste', posicao: 'Armador', attendance: {} }], dates: [] }, finance: {} }
  }) }));
  try {
    const { container } = render(<App />);
    expect(await screen.findByRole('button', { name: 'Abrir menu de navegação' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu de navegação' }));
    expect(screen.getByRole('button', { name: 'Fechar menu' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Menu principal' })).toHaveClass('overflow-y-auto');
    container.querySelector('main').scrollTop = 200;
    fireEvent.click(screen.getByTitle('Sorteio'));
    expect(await screen.findByText('Monte os times em poucos toques')).toBeInTheDocument();
    expect(screen.getByText('Atleta Teste')).toBeInTheDocument();
    expect(container.querySelector('main').scrollTop).toBe(0);
    expect(screen.getByRole('button', { name: 'Abrir menu de navegação' })).toHaveAttribute('aria-expanded', 'false');
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action === 'getInitialAppData')).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('button', { name: 'Jogos' }).at(-1));
    expect(await screen.findByRole('button', { name: 'Abrir menu de navegação' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Monte os times em poucos toques')).not.toBeInTheDocument());
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action === 'getInitialAppData')).toHaveLength(1);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test('sair revoga a sessão no servidor antes de limpar o dispositivo', async () => {
  const token = 'a'.repeat(64);
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', email: 'atleta@cba.test', name: 'Atleta', token }, savedAt: Date.now()
  }));
  const previousFetch = global.fetch;
  global.fetch = jest.fn((_, options) => {
    const body = JSON.parse(options.body);
    if (body.action === 'logoutUser') {
      expect(body.token).toBe(token);
      expect(window.localStorage.getItem('cba_session_v1')).not.toBeNull();
      return Promise.resolve({ ok: true, json: async () => ({ result: 'success' }) });
    }
    return new Promise(() => {});
  });
  try {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(await screen.findByRole('button', { name: 'Entrar no Portal' })).toBeInTheDocument();
    expect(window.localStorage.getItem('cba_session_v1')).toBeNull();
    expect(global.fetch.mock.calls.some(([, options]) => JSON.parse(options.body).action === 'logoutUser')).toBe(true);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
  }
});

test('falha na revogação limpa a sessão local e avisa o usuário', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', email: 'atleta@cba.test', name: 'Atleta', token: 'b'.repeat(64) }, savedAt: Date.now()
  }));
  const previousFetch = global.fetch;
  global.fetch = jest.fn((_, options) => JSON.parse(options.body).action === 'logoutUser'
    ? Promise.reject(new Error('Offline')) : new Promise(() => {}));
  const previousError = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(await screen.findByText(/não foi possível confirmar o encerramento da sessão no servidor/i)).toBeInTheDocument();
    expect(window.localStorage.getItem('cba_session_v1')).toBeNull();
  } finally {
    previousError.mockRestore();
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
  }
});

test('Relatórios ADM abre diretamente com visão completa', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'ADMIN', email: 'admin@cba.test', name: 'Admin', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'relatorios');
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: {
    dashboard: { players: [{ id: 'id-ana', name: 'Ana', attendance: { '2026-04-05': '✅' }, dailyStats: {} }], dates: ['2026-04-05'] }, finance: {}
  } }) }));
  try {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Central de Relatórios 2026' })).toBeInTheDocument();
    expect(screen.getByLabelText('Temporada')).toHaveValue('2026');
    expect(screen.getByLabelText('Atleta')).toHaveValue('todos');
    expect(screen.getByText('Súmulas por data')).toBeInTheDocument();
    expect(global.fetch.mock.calls.filter(([, options]) => JSON.parse(options.body).action !== 'getAnalyticsPreference')).toHaveLength(1);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});


test('Início abre diretamente, sem ponte pelo DOM, e os atalhos mudam de aba', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', email: 'atleta@cba.test', name: 'Atleta', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'inicio');
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async (url, options) => {
    const { action } = JSON.parse(options.body);
    if (action === 'getInitialAppData') return { ok: true, json: async () => ({ data: { dashboard: { players: [], dates: [] }, finance: { summary: { balance: 0, revenue: 0, expense: 0 }, paymentStatus: [], paymentHeaders: [] } } }) };
    if (action === 'bootstrap') return { ok: true, json: async () => ({ result: 'success', user: { name: 'Atleta' }, games: [], events: [], notifications: [], finance: { ownerAthleteId: 'own', periods: [], dues: [] }, overview: {} }) };
    throw new Error(`Ação inesperada: ${action}`);
  });
  try {
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Olá, Atleta' })).toBeInTheDocument();
    expect(container.querySelector('[data-cba-home-anchor]')).toBeNull();
    expect(container.querySelector('[data-portal-experience-v3]')).toBeNull();
    expect(global.fetch.mock.calls.map(([, options]) => JSON.parse(options.body).action).filter(action => action !== 'getAnalyticsPreference')).toEqual(['getInitialAppData', 'bootstrap']);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir minha agenda' }));
    expect(screen.getByRole('heading', { name: 'Minha agenda' })).toBeInTheDocument();
    expect(screen.queryByTitle('Minha agenda')).not.toBeInTheDocument();
    expect(global.fetch.mock.calls.map(([, options]) => JSON.parse(options.body).action).filter(action => action !== 'getAnalyticsPreference')).toEqual(['getInitialAppData', 'bootstrap']);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao Início' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver financeiro' }));
    expect(await screen.findByRole('heading', { name: 'Minhas finanças' })).toBeInTheDocument();
    expect(container.querySelector('[data-cba-finance-2027]')).not.toBeNull();
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test('Eventos abre a tela nova diretamente e confirma presença com resposta visível', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({
    user: { role: 'MEMBER', email: 'atleta@cba.test', name: 'Atleta', token: 'sessao-de-teste' }, savedAt: Date.now()
  }));
  window.localStorage.setItem('cba_last_tab_v1', 'eventos');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const future = new Date(`${today}T12:00:00Z`);
  future.setUTCDate(future.getUTCDate() + 1);
  const event = { id: 'event', name: 'Encontro CBA', startsAt: `${future.toISOString().slice(0, 10)}T18:00:00-03:00`, deadline: today, location: 'Clube', description: 'Evento de teste.', value: 20 };
  const previousFetch = global.fetch;
  let confirmed = false;
  global.fetch = jest.fn(async (_, options) => {
    const { action, itemId } = JSON.parse(options.body);
    if (action === 'getInitialAppData') return { ok: true, json: async () => ({ data: { dashboard: { players: [], dates: [] }, finance: {} } }) };
    if (action === 'bootstrap') return { ok: true, json: async () => ({ result: 'success', user: { name: 'Atleta', role: 'MEMBER', athleteId: 'own' }, games: [], events: [{ ...event, attendees: confirmed ? ['Atleta'] : [] }] }) };
    if (action === 'handleAttendanceUpdate') {
      expect(itemId).toBe('event');
      confirmed = true;
      return { ok: true, json: async () => ({ result: 'success', message: 'Presença atualizada.' }) };
    }
    throw new Error(`Ação inesperada: ${action}`);
  });
  try {
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Eventos & confraternizações' })).toBeInTheDocument();
    expect(screen.getByText('Encontro CBA')).toBeInTheDocument();
    expect(screen.queryByText('Cota Individual')).not.toBeInTheDocument();
    expect(container.querySelector('[data-portal-experience-v3]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar participação' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Sua presença foi confirmada.');
    expect(await screen.findByRole('button', { name: 'Desistir da participação' })).toBeInTheDocument();
    expect(global.fetch.mock.calls.map(([, options]) => JSON.parse(options.body).action).filter(action => action !== 'getAnalyticsPreference')).toEqual([
      'getInitialAppData', 'bootstrap', 'handleAttendanceUpdate', 'bootstrap'
    ]);
    fireEvent.click(screen.getByTitle('Jogos'));
    expect(await screen.findByText('Nenhum jogo agendado')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Calendário de jogos' })).toBeInTheDocument();
    expect(global.fetch.mock.calls.map(([, options]) => JSON.parse(options.body).action).filter(action => action !== 'getAnalyticsPreference')).toEqual([
      'getInitialAppData', 'bootstrap', 'handleAttendanceUpdate', 'bootstrap', 'bootstrap'
    ]);
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test('Meu CBA abre pelo cabeçalho de outra aba mesmo se o Início falhar; navegação continua disponível', async () => {
  window.localStorage.setItem('cba_session_v1', JSON.stringify({ user: { role: 'MEMBER', name: 'Atleta', token: 'a'.repeat(64) }, savedAt: Date.now() }));
  window.localStorage.setItem('cba_last_tab_v1', 'presenca');
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async (_, options) => {
    const { action } = JSON.parse(options.body);
    if (action === 'getInitialAppData') return { ok: true, json: async () => ({ data: { dashboard: { players: [], dates: [] }, finance: {} } }) };
    if (action === 'bootstrap') throw new Error('Início indisponível');
    if (action === 'getMyProfile') return { ok: true, json: async () => ({ profile: { name: 'Atleta', nickname: '', athleteId: 'own' }, attendance: [], stats: [] }) };
    throw new Error(action);
  });
  try {
    render(<App />);
    await screen.findByText(/Visão do elenco em/);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Meu CBA' }));
    expect(await screen.findByRole('heading', { name: 'Meu CBA' })).toBeInTheDocument();
    expect(await screen.findByText('Minha temporada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao Início' }));
    expect(await screen.findByText('Não foi possível carregar o Início')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Meu CBA' }));
    expect(await screen.findByText('Minha temporada')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Presença' }).at(-1));
    expect(await screen.findByText(/Visão do elenco em/)).toBeInTheDocument();
  } finally {
    global.fetch = previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});

test.each(['ADMIN','SUPER_ADMIN','MEMBER'])('menu atual abre as novas Finanças para %s, respeitando o acesso', async role => {
  const token='sessao-financeira-teste';
  window.localStorage.setItem('cba_session_v1', JSON.stringify({user:{role,name:'Atleta',email:'atleta@cba.test',token},savedAt:Date.now()}));
  window.localStorage.setItem('cba_last_tab_v1','presenca');
  const previousFetch=global.fetch;
  const admin=role!=='MEMBER';
  global.fetch=jest.fn(async (url,options)=>{
    const body=JSON.parse(options.body);
    if(body.action==='getInitialAppData')return {ok:true,json:async()=>({result:'success',data:{dashboard:{players:[],dates:[]},finance:{}}})};
    if(body.action==='bootstrap' && String(url).includes('/cba-portal'))return {ok:true,json:async()=>({user:{role},athletes:[{id:'a1',name:'Atleta'}],finance:{accessScope:admin?'all':'own',ownerAthleteId:'a1',currentYear:2027,years:[2027],periods:[],dues:[],entries:[],bankSnapshots:[],eventBudgets:[]}})};
    return {ok:true,json:async()=>({result:'success'})};
  });
  try{
    const {container}=render(<App/>);
    fireEvent.click(within(screen.getByRole('navigation',{name:'Menu principal'})).getByRole('button',{name:'Finanças',exact:true}));
    expect(await screen.findByRole('heading',{name:admin?'Finanças do CBA':'Minhas finanças'})).toBeInTheDocument();
    expect(container.querySelector('[data-cba-finance-2027]')).not.toBeNull();
    expect(screen.queryByText('Situação Anual')).not.toBeInTheDocument();
    if(admin){
      expect(screen.getByText('Saldo PagBank')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button',{name:'Por jogador'}));
      expect(screen.getByText('Total pago')).toBeInTheDocument();
      expect(screen.getByText('Pagamento por PIX')).toBeInTheDocument();
      expect(screen.queryByText('Saldo PagBank')).not.toBeInTheDocument();
    }else{
      expect(screen.queryByRole('button',{name:'Visão geral'})).not.toBeInTheDocument();
      expect(screen.queryByText('Saldo PagBank')).not.toBeInTheDocument();
      expect(screen.getByText('Pagamento por PIX')).toBeInTheDocument();
    }
  }finally{
    global.fetch=previousFetch;
    window.localStorage.removeItem('cba_session_v1');
    window.localStorage.removeItem('cba_last_tab_v1');
  }
});
