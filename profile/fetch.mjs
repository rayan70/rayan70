import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse((await fs.readFile(path.join(root, 'profile/config.json'), 'utf8')).replace(/^\uFEFF/, ''));
const token = process.env.GITHUB_TOKEN;
if (!token) { console.log('GITHUB_TOKEN is not set; skipping GitHub data fetch.'); process.exit(0); }

const query = `query($login:String!){ user(login:$login){ name login followers{totalCount} contributionsCollection{ totalCommitContributions totalPullRequestContributions totalIssueContributions contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}} } repositories(first:100,ownerAffiliations:OWNER, orderBy:{field:PUSHED_AT,direction:DESC}){ totalCount nodes{name url description stargazerCount primaryLanguage{name} languages(first:20,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}} } pullRequests(first:100,states:[OPEN,CLOSED,MERGED]){totalCount} issues(first:100,states:[OPEN,CLOSED]){totalCount} } }`;
const response = await fetch('https://api.github.com/graphql', {method:'POST', headers:{Authorization:`Bearer ${token}`, 'Content-Type':'application/json'}, body:JSON.stringify({query,variables:{login:config.username}})});
if (!response.ok) throw new Error(`GitHub GraphQL returned ${response.status}: ${await response.text()}`);
const payload = await response.json();
if (payload.errors?.length) throw new Error(payload.errors.map(e=>e.message).join('; '));
const user = payload.data.user;
const repos = user.repositories.nodes;
const commitQuery = `query($login:String!){user(login:$login){repositories(first:20,ownerAffiliations:OWNER,orderBy:{field:PUSHED_AT,direction:DESC}){nodes{name defaultBranchRef{target{... on Commit{history(first:10){nodes{oid messageHeadline committedDate}}}}}}}}}`;
const commitResponse=await fetch('https://api.github.com/graphql',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({query:commitQuery,variables:{login:config.username}})});
if(!commitResponse.ok)throw new Error(`GitHub GraphQL commit query returned ${commitResponse.status}: ${await commitResponse.text()}`);
const commitPayload=await commitResponse.json();if(commitPayload.errors?.length)throw new Error(commitPayload.errors.map(e=>e.message).join('; '));
const commits=commitPayload.data.user.repositories.nodes.flatMap(r=>(r.defaultBranchRef?.target?.history?.nodes??[]).map(c=>({sha:c.oid.slice(0,7),message:c.messageHeadline,date:c.committedDate,repo:r.name}))).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20);
const allDays=user.contributionsCollection.contributionCalendar.weeks.flatMap(w=>w.contributionDays);
let currentStreak=0; for(let i=allDays.length-1;i>=0&&allDays[i].contributionCount>0;i--)currentStreak++;
let longestStreak=0,run=0,longestEnd='',longestStart='';for(const day of allDays){if(day.contributionCount){run++;if(run>longestStreak){longestStreak=run;longestEnd=day.date;longestStart=allDays[Math.max(0,allDays.indexOf(day)-run+1)].date;}}else run=0;}
const data = {fetchedAt:new Date().toISOString(), sample:false, followers:user.followers.totalCount, contributions:user.contributionsCollection.contributionCalendar, commitCount:user.contributionsCollection.totalCommitContributions, commits, pullRequests:user.pullRequests.totalCount, issues:user.issues.totalCount, currentStreak,longestStreak,longestStart,longestEnd, repos:repos.map(r=>({name:r.name,url:r.url,description:r.description,stars:r.stargazerCount,language:r.primaryLanguage?.name,languages:r.languages.edges.map(e=>({name:e.node.name,size:e.size}))})), repoCount:user.repositories.totalCount, stars:repos.reduce((n,r)=>n+r.stargazerCount,0)};
const out = path.join(root,'profile/data/github.json'); await fs.mkdir(path.dirname(out),{recursive:true}); await fs.writeFile(out,JSON.stringify(data,null,2)+'\n'); console.log(`Saved GitHub data to ${path.relative(root,out)}.`);
