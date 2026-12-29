import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { QuotesPage } from '../QuotesPage';
import { QuotesService } from '../../../services/quotes.service';
import { useAuthStore } from '../../../stores';
import { useUiStore } from '../../../stores/ui/ui.store';
import { CONFIG, totals } from '../../../utils/quotes/pricing';
import { Access, User } from '../../../interfaces/User';
import { QuotesState, QuoteStatus, QuoteSummary, QuoteView } from '../../../interfaces/Quote';

jest.mock('../../../services/quotes.service');
const service = QuotesService as jest.Mocked<typeof QuotesService>;

const comercial = { key: 'comercial', name: 'Comercial' };
const quote = (status: QuoteStatus): QuoteView => ({
  id: 'q1', number: '1/28-12-2026', version: 1, customer: 'Cliente Demo', status, type: 'obra', route: 'B', businessLine: 'PCI', requestedBy: comercial,
  config: { ...CONFIG, confirmed: true }, discount: 0, doubts: [], followups: [], approvedBy: null, approvedAt: null, reviewNote: null, lostReason: null,
  totals: totals({ type: 'obra', discount: 0 }, [], CONFIG), lines: [{ id: 'l1', description: 'Codo 2"', quantity: 2, unit: 'und', item: null, candidates: [], issues: [{ code: 'sin_match', text: 'No está en el catálogo' }], differences: [] }],
} as unknown as QuoteView);

const open = (path: string, permissions: Access[] = ['QUOTES'], key = 'aux') => {
  useAuthStore.setState({ user: { key, permissions } as User });
  service.getState.mockResolvedValue({ user: { key, name: key, isAdmin: permissions.includes('ADMIN') }, users: [comercial], config: CONFIG, ai: false, aiUsed: 0, products: 3 } as unknown as QuotesState);
  render(<MemoryRouter initialEntries={[path]}><QuotesPage /></MemoryRouter>);
};

beforeEach(() => {
  jest.clearAllMocks();
  useUiStore.setState({ isLoading: false });
});

test('sin el permiso no carga nada', () => {
  open('/cotizaciones', ['TYG']);
  expect(service.getState).not.toHaveBeenCalled();
});

test('la lista avisa a quien debe aprobar y abre la cotización', async () => {
  service.list.mockResolvedValue([{ ...quote('por_aprobar'), createdAt: Date.now(), total: 100, sentAt: null } as unknown as QuoteSummary]);
  service.get.mockResolvedValue(quote('por_aprobar'));
  open('/cotizaciones', ['QUOTES'], 'comercial');
  fireEvent.click(await screen.findByRole('button', { name: /1\/28-12-2026 \(Cliente Demo\)/ }));
  expect(await screen.findByRole('button', { name: 'Aprobar' })).toBeEnabled();
});

test('otra persona no puede aprobar', async () => {
  service.get.mockResolvedValue(quote('por_aprobar'));
  open('/cotizaciones?id=q1');
  expect(await screen.findByRole('button', { name: 'Aprobar' })).toBeDisabled();
  expect(screen.getByText(/La debe aprobar Comercial/)).toBeInTheDocument();
});

test('quien pidió la aprobación no la aprueba, y se dice quién puede', async () => {
  service.get.mockResolvedValue({ ...quote('por_aprobar'), submittedBy: comercial });
  open('/cotizaciones?id=q1', ['QUOTES'], 'comercial');
  expect(await screen.findByRole('button', { name: 'Aprobar' })).toBeDisabled();
  expect(screen.getByText(/La debe aprobar un administrador, porque Comercial la solicitó/)).toBeInTheDocument();
});

test('un administrador ve Aprobar en el borrador, no Pedir aprobación', async () => {
  service.get.mockResolvedValue(quote('borrador'));
  open('/cotizaciones?id=q1', ['ADMIN'], 'gerente');
  expect(await screen.findByRole('button', { name: 'Aprobar' })).toBeDisabled(); // aún hay ítems por resolver
  expect(screen.queryByRole('button', { name: 'Pedir aprobación' })).not.toBeInTheDocument();
});

test('con ítems por resolver no se pide aprobación, y se puede crear el producto', async () => {
  service.get.mockResolvedValue(quote('borrador'));
  service.createProduct.mockResolvedValue({});
  open('/cotizaciones?id=q1');
  expect(await screen.findByRole('button', { name: 'Pedir aprobación' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Precio de venta (si lo tienes)'), { target: { value: '45.000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }));
  await waitFor(() => expect(service.createProduct).toHaveBeenCalledWith('q1', 'l1', expect.objectContaining({ description: 'Codo 2"', price: 45000 })));
});

test('lee el texto y muestra las dudas; un error se avisa', async () => {
  open('/cotizaciones?tab=nueva');
  service.readText.mockRejectedValueOnce(new Error('Pega el texto de la solicitud'));
  fireEvent.click(await screen.findByRole('button', { name: 'Leer texto' }));
  await waitFor(() => expect(useUiStore.getState().snackbar).toMatchObject({ severity: 'error', message: 'Pega el texto de la solicitud' }));
  service.readText.mockResolvedValueOnce({ customer: 'Ana', contact: null, email: null, phone: null, lines: [{ description: 'Tee 4"', quantity: 0, unit: 'und' }], doubts: ['Falta la cantidad'] });
  fireEvent.click(screen.getByRole('button', { name: 'Leer texto' }));
  expect(await screen.findByText('Falta la cantidad')).toBeInTheDocument();
  expect(screen.getByDisplayValue('Tee 4"')).toBeInTheDocument();
});

test('solo un administrador cambia los parámetros, incluido el tope de IA', async () => {
  service.saveConfig.mockResolvedValue({});
  open('/cotizaciones?tab=parametros', ['ADMIN'], 'gerente');
  const limit = await screen.findByLabelText('Tope de lecturas con IA al mes');
  const save = screen.getByRole('button', { name: 'Guardar' });
  expect(save).toBeDisabled();
  fireEvent.change(limit, { target: { value: '40' } });
  expect(screen.getByText('Hay cambios sin guardar')).toBeInTheDocument();
  fireEvent.change(limit, { target: { value: '100' } });
  expect(save).toBeDisabled(); // volvió a lo guardado
  fireEvent.change(limit, { target: { value: '40' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(service.saveConfig).toHaveBeenCalledWith(expect.objectContaining({ aiMonthlyLimit: 40, iva: 0.19 })));
});

test.each([['precios', /No hay precios pendientes/], ['seguimiento', /No hay cotizaciones enviadas/], ['catalogo', /3 producto\(s\)/]])('abre la pestaña %s', async (tab, text) => {
  service.missingPrices.mockResolvedValue([]);
  service.followups.mockResolvedValue([]);
  open(`/cotizaciones?tab=${tab}`);
  expect(await screen.findByText(text)).toBeInTheDocument();
});

test('explica las reglas de precios con el plazo configurado', async () => {
  service.list.mockResolvedValue([]);
  open('/cotizaciones');
  fireEvent.click(await screen.findByRole('button', { name: 'Cómo se actualizan los precios' }));
  expect(screen.getByText(new RegExp(`vence a los ${CONFIG.maxPriceAgeDays} días`))).toBeInTheDocument();
  expect(screen.getByText(/lo cambia un administrador en Parámetros/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Ir a Parámetros' })).not.toBeInTheDocument();
});

test('un número escrito tras el 0 inicial lo reemplaza, y los decimales se respetan', async () => {
  open('/cotizaciones?tab=parametros', ['ADMIN']);
  const field = await screen.findByLabelText('Administración (%)') as HTMLInputElement;
  fireEvent.focus(field);
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, 1]);
  for (const [typed, shown] of [['09', '9'], ['0,5', '0,5'], ['0', '0'], ['10', '10'], ['', '']]) {
    fireEvent.change(field, { target: { value: typed } });
    expect(field).toHaveValue(shown);
  }
});

test('los parámetros sin guardar se conservan al cambiar de pestaña, y al guardar quedan los valores guardados', async () => {
  let config = CONFIG;
  service.saveConfig.mockImplementation(async (c) => { config = c; return {}; });
  open('/cotizaciones?tab=parametros', ['ADMIN']);
  service.getState.mockImplementation(async () => ({ user: { key: 'aux', name: 'aux', isAdmin: true }, users: [comercial], config, ai: false, aiUsed: 0, products: 3 }) as unknown as QuotesState);
  fireEvent.change(await screen.findByLabelText('Administración (%)'), { target: { value: '9' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Catálogo' }));
  expect(await screen.findByText(/3 producto\(s\)/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Parámetros' }));
  expect(screen.getByLabelText('Administración (%)')).toHaveValue('9');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled());
  expect(config.aiu.administracion).toBe(0.09);
  expect(screen.getByLabelText('Administración (%)')).toHaveValue('9');
});

test.each([
  ['2026-06-01', true, 'Precio vencido: es del 01/06/2026. Escribe el de hoy y guárdalo'],
  [undefined, true, 'Precio sin fecha. Escribe el de hoy y guárdalo'],
  ['2026-12-20', false, 'El actual es del 20/12/2026'],
])('el campo del precio advierte solo si está vencido o sin fecha (%s)', async (priceDate, expired, text) => {
  const q = quote('borrador');
  Object.assign(q.lines[0], { item: { code: 'PR-5', description: 'Extintor', unit: 'und', price: 85000, priceDate, synonyms: [] }, issues: expired ? [{ code: 'precio_vencido', text: 'Precio vencido o sin fecha' }] : [] });
  service.get.mockResolvedValue(q);
  open('/cotizaciones?id=q1');
  if (!expired) fireEvent.click(await screen.findByRole('button', { name: 'Cambiar' }));
  expect(await screen.findByText(text)).toBeInTheDocument();
});

test('eliminar un borrador pide confirmación y vuelve a la lista', async () => {
  service.get.mockResolvedValue(quote('borrador'));
  service.list.mockResolvedValue([]);
  service.setStatus.mockResolvedValue({ taskClosed: null, request: 'SOL-2026-0001' });
  open('/cotizaciones?id=q1');
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar borrador' }));
  expect(screen.getByText(/su número no se vuelve a usar/)).toBeInTheDocument();
  expect(service.setStatus).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar borrador' }));
  await waitFor(() => expect(service.setStatus).toHaveBeenCalledWith('q1', 'descartada'));
  expect(await screen.findByText('Aún no hay cotizaciones enviadas.')).toBeInTheDocument();
});

test('una versión corregida se explica y se confirma antes de crearla', async () => {
  service.get.mockResolvedValue(quote('enviada'));
  service.newVersion.mockResolvedValue({ id: 'q2' });
  open('/cotizaciones?id=q1');
  expect(await screen.findByRole('button', { name: 'Crear versión corregida' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Eliminar borrador' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Crear versión corregida' }));
  expect(screen.getByText(/La 1\/28-12-2026 no cambia/)).toBeInTheDocument();
  expect(service.newVersion).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Crear versión' }));
  await waitFor(() => expect(service.newVersion).toHaveBeenCalledWith('q1'));
});
