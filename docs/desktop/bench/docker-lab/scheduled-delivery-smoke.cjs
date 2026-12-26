// Runs inside disposable Genyxo Docker lab; compiledDelivery is prepended by the runner.
const assert=require("node:assert/strict"),mysql=require("mysql2/promise"),vm=require("node:vm");
const {randomBytes}=require("node:crypto");
const exportsFromFixture={};
vm.runInNewContext(Buffer.from(compiledDelivery,"base64").toString("utf8"),{
 exports:exportsFromFixture,require(id){assert.equal(id,"@nestjs/common");return require(id);},
 Date,
});
(async()=>{
 const e=process.env;assert.equal(e.NODE_ENV,"test");assert.equal(e.MYSQLHOST,"mysql");assert.equal(e.MYSQLDATABASE,"genyxo_desktop_lab");
 const pool=mysql.createPool({host:"mysql",user:e.MYSQLUSER,password:e.MYSQLPASSWORD,database:e.MYSQLDATABASE,connectionLimit:8});
 let taskId,userId,key;
 try{
   const [db]=await pool.query("SELECT DATABASE() AS name");assert.equal(db[0].name,"genyxo_desktop_lab");
   const [fixture]=await pool.execute("SELECT id FROM users WHERE name=? ORDER BY id DESC LIMIT 1",["Synthetic Native Lab"]);
   assert.equal(fixture.length,1,"Run the dedicated native Account lab smoke first");
   userId=fixture[0].id;
   const [i]=await pool.execute("INSERT INTO chat_workspace_records(userId,kind,recordKey,data) VALUES (?,'task',?,?)",[
     userId,"delivery-lab-"+randomBytes(16).toString("hex"),JSON.stringify({status:"paused",enabled:false}),
   ]);taskId=i.insertId;
   const epoch=new Date().toISOString(), scheduleId="genyxo-task-"+taskId;
   key="scheduled:"+taskId+":"+epoch;
   const records={
    async findOne({where}){
      const params=where.kind==="task"?["id",where.id]:["recordKey",where.recordKey];
      // SQL identifier is a closed literal selected from an internal enum; values are bound.
      const [rows]=await pool.execute("SELECT id,userId,kind,recordKey,data FROM chat_workspace_records WHERE userId=? AND kind=? AND "+params[0]+"=?",[where.userId,where.kind,params[1]]);
      const r=rows[0];return r?{...r,data:typeof r.data==="string"?JSON.parse(r.data):r.data}:null;
    },
    async insert(record){return pool.execute("INSERT INTO chat_workspace_records(userId,kind,recordKey,data) VALUES (?,?,?,?)",[record.userId,record.kind,record.recordKey,JSON.stringify(record.data)]);}
   };
   const body={taskId,userId,scheduleId,triggeredAt:epoch};
   let starts=0;const inert={async run(row,automated){assert.equal(row.id,taskId);assert.equal(automated,true);starts++;return "recorded";}};
   const call=()=>exportsFromFixture.executeScheduledWorkerDelivery(records,inert,body,key);
   const result=await Promise.all(Array.from({length:8},call));
   assert.equal(result.filter(x=>x.status==="completed").length,1);assert.equal(result.filter(x=>x.status==="skipped").length,7);
   assert.equal((await call()).status,"skipped");assert.equal(starts,1);
   console.log("PASS: real MySQL unique claim, 8 concurrent deliveries, exactly one inert runner call, replay skipped");
 } finally {
   if(taskId&&userId) {
     if(key)await pool.execute("DELETE FROM chat_workspace_records WHERE userId=? AND kind='scheduled-run' AND recordKey=?",[userId,key]);
     await pool.execute("DELETE FROM chat_workspace_records WHERE userId=? AND kind='task' AND id=?",[userId,taskId]);
   }
   await pool.end();
 }
})().catch(e=>{console.error("Disposable delivery fixture failed: "+e.name+(e.code?" "+e.code:""));process.exitCode=1});

