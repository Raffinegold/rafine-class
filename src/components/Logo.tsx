import { cn } from '../lib/util';

/**
 * 라피네코딩 공식 마스코트 '라피래' 로고 (public/logo.png)
 * — 헤더·로그인·리포트처럼 브랜드가 보이는 자리에 둥근 프레임으로 사용합니다.
 */
export default function Logo({
  size = 'md',
  tone = 'light',
  className,
  alt = '라피네코딩 마스코트 라피래',
}: {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** light: 흰 배경 위 / dark: 어두운·컬러 배경 위 */
  tone?: 'light' | 'dark';
  className?: string;
  alt?: string;
}) {
  const dims = {
    xs: 'h-7 w-7 rounded-lg',
    sm: 'h-8 w-8 rounded-xl',
    md: 'h-9 w-9 rounded-xl',
    lg: 'h-12 w-12 rounded-2xl',
    xl: 'h-16 w-16 rounded-[22px]',
  }[size];

  return (
    <img
      src={`${import.meta.env.BASE_URL}logo.png`}
      alt={alt}
      className={cn(
        'shrink-0 bg-[#0A1B3C] object-cover shadow-soft',
        dims,
        tone === 'light'
          ? 'ring-2 ring-white ring-offset-2 ring-offset-brand-100'
          : 'ring-2 ring-white/85',
        className
      )}
    />
  );
}
