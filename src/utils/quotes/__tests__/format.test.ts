import { amountText, money, parseAmount, parsePercent, percentText } from '../format';

describe('formato de cotizaciones', () => {
  it('lee cantidades como se escriben en Colombia', () => {
    expect(parseAmount('1.250.000')).toBe(1250000);
    expect(parseAmount('$ 28.000,50')).toBe(28000.5);
    expect(parseAmount('2.5')).toBe(2.5);
    expect(parseAmount('0.125')).toBe(0.125);
    expect(parseAmount('')).toBeNaN();
    expect(parseAmount('pendiente')).toBeNaN();
  });

  it('convierte porcentajes en ambos sentidos', () => {
    expect(parsePercent('12,5')).toBe(0.125);
    expect(percentText(0.125)).toBe('12,5');
  });

  it('muestra valores y vacíos', () => {
    expect(money(null)).toBe('sin precio');
    expect(money(28000)).toContain('28');
    expect(amountText(2.5)).toBe('2,5');
    expect(amountText(0)).toBe('');
  });
});
