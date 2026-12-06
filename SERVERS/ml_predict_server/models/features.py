import numpy as np
from config.settings import HORIZONS

def features(t,f,d,i,h):
    return [f[i],d[i],f[i-1],f[i-3],f[i-5],(f[i]-f[i-5])/max(t[i]-t[i-5],0.01),h]


def arrays(df):
    return df.createdAt.astype('int64').to_numpy()/60e9, df.fillLevel.to_numpy(), df.distanceCm.to_numpy()


def samples(df):
    t,f,d = arrays(df)
    X,y,orig,end = [],[],[],[]
    for i in range(5,len(t)-1):
        for h in HORIZONS:
            j = np.searchsorted(t,t[i]+h)
            if j<len(t) and t[j]-t[i]-h <= min(2,h*.25):
                X.append(features(t,f,d,i,h)); y.append(f[j]); orig.append(i); end.append(j)
    return np.asarray(X),np.asarray(y),np.asarray(orig),np.asarray(end)


