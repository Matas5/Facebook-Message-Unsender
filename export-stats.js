const localInfo=document.getElementById('localInfo');
async function showLocal(save=false) {
  try {
    const snapshot=await localSnapshot();
    localInfo.textContent=snapshotText(snapshot);
    if(save) downloadSnapshot(snapshot);
  } catch(error) {localInfo.textContent=error.message;}
}
document.getElementById('downloadStats').onclick=()=>showLocal(true);
showLocal();
