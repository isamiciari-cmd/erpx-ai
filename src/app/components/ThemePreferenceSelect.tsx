import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';

export function ThemePreferenceSelect({ className }: { className?: string }) {
  const { t } = useTranslation('workspace');
  const { preference, setTheme } = useTheme();

  return (
    <select
      className={className}
      aria-label={t('shell.theme')}
      title={t('shell.theme')}
      value={preference}
      onChange={(event) => {
        const next = event.currentTarget.value;
        if (next === 'system' || next === 'light' || next === 'dark') setTheme(next);
      }}
    >
      <option value="system">{t('shell.themeSystem')}</option>
      <option value="light">{t('shell.themeLight')}</option>
      <option value="dark">{t('shell.themeDark')}</option>
    </select>
  );
}
