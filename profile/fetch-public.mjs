import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const config=JSON.parse((await fs.readFile(path.join(root,'profile/config.json'),'utf8')).replace(/^\uFEFF/,''));
const apiHeaders={'User-Agent':'profile-cards','Accept':'application/vnd.github+json'};
async function get(url){const response=await fetch(url,{headers:apiHeaders});if(!response.ok)throw new Error(`GitHub returned ${response.status} for ${url}`);return response;}
const user=await get(`https://api.github.com/users/${config.username}`).then(r=>r.json());
const repos=await get(`https://api.github.com/users/${config.username}/repos?per_page=100&sort=updated`).then(r=>r.json());
const details=[];
for(const repo of repos){
  const languageResponse=await get(`https://api.github.com/repos/${config.username}/${repo.name}/languages`).then(r=>r.json());
  const commitResponse=await get(`https://api.github.com/repos/${config.username}/${repo.name}/commits?per_page=12`);
  const recentCommits=await commitResponse.json();
  const lastPage=commitResponse.headers.get('link')?.match(/[?&]page=(\d+)>; rel="last"/);
  const commitCount=lastPage?Number(lastPage[1]):recentCommits.length;
  details.push({repo,languages:languageResponse,commitCount,commits:recentCommits.map(c=>({sha:c.sha.slice(0,7),message:c.commit.message.split('\n')[0],date:c.commit.author.date,repo:repo.name}))});
  await new Promise(resolve=>setTimeout(resolve,180));
}
const search=async term=>(await get(`https://api.github.com/search/issues?q=${encodeURIComponent(term)}`)).json();
const [pullRequests,issues,calendarHtml]=await Promise.all([
  search(`author:${config.username} type:pr`),search(`author:${config.username} type:issue`),
  get(`https://github.com/users/${config.username}/contributions`).then(r=>r.text())
]);
const days=[];
for(const match of calendarHtml.matchAll(/<td\b[^>]*>/g)){
  const tag=match[0],date=tag.match(/data-date="([^"]+)"/)?.[1],id=tag.match(/id="(contribution-day-component-[^"]+)"/)?.[1];
  if(!date||!id)continue;
  const tooltipAt=calendarHtml.indexOf(`for="${id}"`),tooltip=calendarHtml.slice(tooltipAt,tooltipAt+300);
  const contributionCount=Number(tooltip.match(/>(\d+) contribution(?:s)? on/i)?.[1]||0);
  days.push({date,contributionCount});
}
days.sort((a,b)=>a.date.localeCompare(b.date));
let currentStreak=0;for(let i=days.length-1;i>=0&&days[i].contributionCount>0;i--)currentStreak++;
let longestStreak=0,run=0,longestStart='',longestEnd='';
for(let i=0;i<days.length;i++){if(days[i].contributionCount){run++;if(run>longestStreak){longestStreak=run;longestStart=days[i-run+1].date;longestEnd=days[i].date;}}else run=0;}
const languagesByRepo=details.map(({repo,languages})=>({name:repo.name,url:repo.html_url,description:repo.description,stars:repo.stargazers_count,language:repo.language,languages:Object.entries(languages).map(([name,size])=>({name,size}))}));
const data={fetchedAt:new Date().toISOString(),sample:false,source:'GitHub public APIs',followers:user.followers,contributions:{totalContributions:days.reduce((n,d)=>n+d.contributionCount,0),weeks:Array.from({length:Math.ceil(days.length/7)},(_,i)=>({contributionDays:days.slice(i*7,i*7+7)}))},commitCount:details.reduce((n,r)=>n+r.commitCount,0),commits:details.flatMap(r=>r.commits).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20),pullRequests:pullRequests.total_count,issues:issues.total_count,repos:languagesByRepo,repoCount:user.public_repos,stars:repos.reduce((n,r)=>n+r.stargazers_count,0),currentStreak,longestStreak,longestStart,longestEnd};
const output=path.join(root,'profile/data/github.json');await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(data,null,2)+'\n');
console.log(`Saved real public GitHub stats: ${data.repoCount} repos, ${data.commitCount} commits, ${data.contributions.totalContributions} contributions.`);
