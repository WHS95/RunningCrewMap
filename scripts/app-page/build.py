"""RUNHOUSE CLUB 앱 소개 페이지(/app)를 만든다: python3 scripts/app-page/build.py
체험 화면은 public/league/demo.html 을 읽어 쓰고, 결과는 public/app/index.html 한 장이다(직접 고치지 않는다).
시안용으로 상대 경로 한 벌이 필요하면 폴더를 넘긴다: python3 scripts/app-page/build.py <폴더>"""
import json,os,re,shutil,sys
HERE=os.path.dirname(os.path.abspath(__file__)); PUB=os.path.join(HERE,'..','..','public')
d=open(os.path.join(PUB,'league','demo.html'),encoding='utf-8').read()
css=max(re.findall(r'<style>(.*?)</style>',d,re.S),key=len); css=re.sub(r'@media \(prefers-color-scheme: dark\) \{ :root.*?\} \}\n','',css); css=re.sub(r':root\[data-theme="dark"\].*?\}\n','',css); assert 'prefers-color-scheme' not in css and 'data-theme' not in css
js=re.search(r'<script>\n(.*?)</script>',d,re.S).group(1)
# 체험 첫 화면: 이미 러닝 앱을 쓰는 분이 대부분이라 연동을 맨 위에 둔다
a=re.search(r'      <div class="kick">역할로 써 보기</div>\n.*?"건강 앱 기록 가져오기", "", true\)\}\n',js,re.S); assert a and a[0].count('roleCard(')==4
js=js.replace(a[0],'''      <div class="kick">쓰던 러닝 앱이 있다면</div>
      ${roleCard("pick", "health", D.watch, "쓰던 앱 기록 가져오기", "나이키런클럽 · Garmin 등", true)}
      <div class="kick">역할로 써 보기</div>
      ${roleCard("pick", "leader", D.crew, "크루장 · 운영진", "출석과 크루원 관리", true)}
      ${roleCard("pick", "member", D.run, "크루원", "러닝과 크루 레벨", true)}
      <div class="kick">기능 하나만 보기</div>
      ${roleCard("pick", "invite", D.key, "크루원 초대하기", "", true)}
''')
r=lambda f:open(os.path.join(HERE,f),encoding='utf-8').read()
# 체험 날짜: 원본은 2026.10.22(목)을 오늘로 쓴다. 열어 본 날 이전의 가장 가까운 「22일 이후 목요일」로 통째로 옮기면 요일과 '이번 달'이 모두 맞는다
def tok(t):
    t=re.sub(r'2026\.10\.01 ~ 10\.31','${DT.range}',t)
    t=re.sub(r'10월 22일 목요일','${DT.m}월 ${DT.day}일 목요일',t)
    t=re.sub(r'10월 4주','${DT.m}월 ${DT.week}주',t)
    t=re.sub(r'2026년 10월','${DT.y}년 ${DT.m}월',t)
    t=re.sub(r'10월','${DT.m}월',t)
    t=re.sub(r'2026\.10\.(\d\d)',lambda m:'${DT.ymd(%d)}'%int(m[1]),t)
    return re.sub(r'(?<![\d.])10\.([0-3]\d)(?!\d|km)',lambda m:'${DT.md(%d)}'%int(m[1]),t)
js=js.replace('"10.15 (수)"','"10.15 (목)"')
P=r'2026\.10\.|10월|(?<![\d.])10\.[0-3]\d(?!\d)'
out=[]
for ln in js.split('\n'):
    if ln.strip().startswith('//') or not re.search(P,ln): out.append(ln); continue
    c=ln.find('   //'); tail=ln[c:] if c>0 else ''; ln=ln[:c] if c>0 else ln
    ln=re.sub(r'"([^"`$<>]*)"',lambda m:'`'+tok(m[1])+'`' if re.search(P,m[1]) else m[0],ln)
    ln=re.sub(r'(>|^|」|\s)([^<>`"]*?(?:10월)[^<>`"]*?)(?=<)',lambda m:m[1]+tok(m[2]),ln)
    ln=re.sub(r'(?<!`)2026\.10\.22 \(목\)',"${DT.ymd(22)} (목)",ln)
    ln=ln.replace('`2026.10.22 ${clock()}`','`${DT.ymd(22)} ${clock()}`').replace('`10.22 ${L.kind}','`${DT.md(22)} ${L.kind}').replace('10월</span><span class="num"','${DT.m}월</span><span class="num"')
    out.append(ln+tail)
js='\n'.join(out).replace('2026.${m.date}','${DT.y}.${m.date}').replace('2026.${d','${DT.y}.${d')
js=js.replace('days[i + 1]','days[i + 23 - DT.day]').replace('const avg = km / 22','const avg = km / DT.day')
js=re.sub(r'(>[^<>`]*)2026\.10\.22',lambda m:m[1]+'${DT.ymd(22)}',js)
left=[l.strip()[:200] for l in js.split('\n') if re.search(r'2026\.|2026년|10월|"10\.\d\d',l) and not l.strip().startswith('//')]
assert len(left)<=1,left   # 자동으로 바뀌지 않는 날짜가 새로 생기면 멈춘다
pre="""window.DT = (() => { const t = new Date(); t.setHours(12, 0, 0, 0); while (t.getDay() !== 4 || t.getDate() < 22) t.setDate(t.getDate() - 1); const p = n => String(n).padStart(2, "0"), at = d => { const x = new Date(t); x.setDate(t.getDate() + d - 22); return x; }, y = t.getFullYear(), m = t.getMonth() + 1, last = new Date(y, m, 0).getDate();
  return { y, m, day: t.getDate(), week: Math.ceil((t.getDate() + (new Date(y, m - 1, 1).getDay() + 6) % 7) / 7), range: `${y}.${p(m)}.01 ~ ${p(m)}.${last}`, md: d => { const x = at(d); return p(x.getMonth() + 1) + "." + p(x.getDate()); }, ymd: d => { const x = at(d); return x.getFullYear() + "." + p(x.getMonth() + 1) + "." + p(x.getDate()); } }; })();
window.goalCard = (km, st, nx) => `<div class="card" style="padding:20px"><div class="row between"><span style="font-size:14px;font-weight:600;color:var(--fg2)">크루 목표</span><span class="tag lime">진행 중</span></div>
  <div class="row between" style="align-items:flex-end;padding-top:8px"><span style="font-size:42px;line-height:48px;font-weight:800;letter-spacing:-.04em">${st}</span><span style="font-size:14px;font-weight:600;color:var(--fg2)">${nx}</span></div>
  <div class="seg"><span><i></i></span><span><i></i></span><span><i style="transform:scaleX(.013)"></i></span><span><i style="transform:scaleX(0)"></i></span></div>
  <div style="display:grid;grid-template-columns:1fr 1fr"><div><div class="cap">함께 달린 거리</div><div class="num" style="font-size:26px;line-height:34px;color:var(--lime)">${km}<span style="font-size:14px"> km</span></div></div><div><div class="cap">가입 크루원</div><div class="num" style="font-size:26px;line-height:34px">24<span style="font-size:14px"> 명</span></div></div></div></div>
  <div style="padding:18px 4px 8px;font-size:18px;font-weight:700">단계별 목표</div><div class="card" style="padding:4px 14px">${[["1", "300km"], ["2", "550km"], ["3", "1,500km"], ["4", "2,600km"]].map(([n, d]) => `<div class="row stg"><b class="num">${n}</b><span class="grow">${n}단계</span><span class="num" style="font-size:17px">${d}</span></div>`).join("")}</div>`;
"""
i=js.index('  const league = () =>'); j=js.index('  const menu = inHealth')
js=pre+js[:i]+'  const league = () => `<div class="scroll" data-scroll><div class="pad"><div class="top"><h1>리그</h1></div>${goalCard("562", "2단계", "3단계까지 938km")}</div></div>`;\n'+js[j:]
qa=re.findall(r'<div><dt>(.*?)</dt><dd>(.*?)</dd></div>',d)
fq=[("쓰던 러닝 앱을 계속 써도 되나요?","네. 나이키런클럽, Garmin, Apple Watch, 삼성 헬스, Strava, COROS처럼 쓰던 앱으로 뛰면 돼요. 아이폰은 Apple 건강, 갤럭시는 헬스 커넥트로 기록을 보내도록 한 번 켜 두면 런하우스에서 가져올 수 있어요."),("크루원은 어떻게 초대하나요?","크루 스페이스 메뉴의 소식·공유에서 초대 코드를 만들어 보내면 돼요. 받은 분은 앱을 설치하고 코드를 넣은 뒤 가입 안내에 동의하면 바로 크루원이 돼요.")]+qa
FAQ='<section class="faq"><h2><span class="en" lang="en">Good to know</span>자주 묻는 것</h2><div>'+''.join(f'<details><summary>{q}</summary><p>{a}</p></details>' for q,a in fq)+'</div></section>'
body=r('film.html').replace('{{QR}}',r('qr.svg').strip()).replace('{{FAQ}}',FAQ)
h=f'''<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>RUNHOUSE CLUB 소개 시안</title>
<meta name="claude:search" content="런하우스 리그 앱 소개 페이지 시안. 검은 화면에서 RUNHOUSE CLUB 글자가 풀리며 시작해, 스크롤하면 새벽 러닝 영상이 아침으로 밝아지고, 입체 폰이 돌다가 정면에서 멈춰 앱을 직접 눌러 볼 수 있어요. 러닝 크루 앱 랜딩 페이지, 인터랙티브 목업.">
<meta property="og:title" content="RUNHOUSE CLUB">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:ital,wdth,wght@1,125,900&family=Noto+Sans+KR:wght@400..900&display=swap">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>{css}
{r('film.css').replace(':root {',':root {{'.replace('{{','{')+' --f-body: "Noto Sans KR", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif;',1)}</style>
</head>
<body>
{body}
<script>
{js}</script>
<script>
{r('film.js')}</script>
</body>
</html>
'''
web=h.replace('"film/','"/app/film/').replace('url(film/','url(/app/film/')
web=re.sub(r'<meta name="claude:search".*?>\n','',web)
T,D='RUNHOUSE CLUB | 러닝 크루를 위한 앱','크루의 모든 러닝을 한곳에 모아요. 출석과 거리를 기록하고 시즌 목표를 함께 채우는 러닝 크루 앱이에요. 설치하기 전에 직접 눌러 볼 수 있어요.'
# 검색엔진에 알려 주는 앱 정보. 별점처럼 바뀌는 값은 넣지 않는다
LD={'@context':'https://schema.org','@type':'MobileApplication','name':'RUNHOUSE CLUB','alternateName':['런하우스','런하우스 리그'],'description':D,'url':'https://www.runhouse.club/app','image':'https://www.runhouse.club/app/og.png','applicationCategory':'HealthApplication','operatingSystem':'iOS, Android','inLanguage':'ko','offers':{'@type':'Offer','price':'0','priceCurrency':'KRW'},'installUrl':['https://apps.apple.com/kr/app/id6808215626','https://play.google.com/store/apps/details?id=com.runhouse.app'],'publisher':{'@type':'Organization','name':'런하우스','url':'https://www.runhouse.club'}}
web=re.sub(r'<title>.*?</title>',f'<title>{T}</title>',web)
web=web.replace('<meta property="og:title" content="RUNHOUSE CLUB">',f'''<meta name="description" content="{D}">
<link rel="canonical" href="https://www.runhouse.club/app">
<link rel="icon" href="/favicon.ico">
<meta property="og:type" content="website">
<meta property="og:locale" content="ko_KR">
<meta property="og:site_name" content="RUNHOUSE CLUB">
<meta property="og:url" content="https://www.runhouse.club/app">
<meta property="og:title" content="{T}">
<meta property="og:description" content="{D}">
<meta property="og:image" content="https://www.runhouse.club/app/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="RUNHOUSE CLUB, 함께 달리는 러닝 크루를 위한 곳">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{json.dumps(LD,ensure_ascii=False)}</script>''')
open(os.path.join(PUB,'app','qr.svg'),'w',encoding='utf-8').write(r('qr.svg').replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ',1))   # 홈 PC 소개에서 쓴다
open(os.path.join(PUB,'app','index.html'),'w',encoding='utf-8').write(web); print('public/app/index.html',len(web))
if len(sys.argv)>1:
    S=sys.argv[1]; shutil.copytree(os.path.join(PUB,'app','film'),os.path.join(S,'film'),dirs_exist_ok=True); shutil.copy(os.path.join(PUB,'league','join-og.png'),os.path.join(S,'film'))
    open(os.path.join(S,'index.html'),'w',encoding='utf-8').write(h.replace('/league/join-og.png','film/join-og.png'))
