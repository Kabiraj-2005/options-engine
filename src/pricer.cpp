#include<cmath> // covers the basic maths functions that we use duringg the entire code.
#include<iostream>// for printing results and error std::cout and std::cerr , the command line arguements come through arggv , not iostream 
#include<random>// gives us two seperate tools , std::mt19937 (the generator) and std::normal_distribution
#include<chrono>// ggives us the clock and the type for holding lengths of time. 
#include<thread>// making threadings , splitting the code and then joining them at the end. Basic multithreading 
#include<vector> // dynamic array 
#include<string> // string and stoull (parse function etc..)
#include<iomanip>// Output formatting (std::setprecision(4), so prices print as 52.6884 and not 52.6884469824)
#include<algorithm>// common ready nade functions (std::max(ST-K, 0.0), the payoff)
#include<limits> // type limits 
#include<stdexcept> // standard error types for exception handling 

double norm_cdf(double x){
return 0.5*std::erfc(-x/std::sqrt(2));
} // What’s the chance a standard normal number lands below x?
//What’s erfc doing there? C++ has no ready-made normal CDF. <cmath> has erfc, the “complementary error function,” a closely related function from physics. 0.5*erfc(-x/sqrt(2)) is just the conversion formula from one to the other. Memorise that line as a translation, not as something to derive.


double black_scholes(double S , double K , double T , double r , double v , bool is_put){

double d1 = (std::log(S/K) + (r+0.5*v*v)*T) / (v* std::sqrt(T));
                 //how far is the share from strike.   // spread grows with the squart of T 
double d2 = d1 - v * std::sqrt(T);

if(is_put){
    return K*std::exp(-r*T)*norm_cdf(-d2) - S*norm_cdf(-d1) ; 

}

return S* norm_cdf (d1) - K*std::exp(-r*T)*norm_cdf(d2);
}// the Black Scholles formula: used for computing the price of europeans options. S:Current stock price , K: Strike Price , T : Time to Expiry(years), r : Risk-free interest rate, what you would earn on a safe investment.
// v: Volatility
// d1 and d2 are the soluions of the differential equation.

// Exact Black-Scholes delta: how much the option price moves when the share
// price S moves by 1. Call: N(d1). Put: N(d1) - 1.
double black_scholes_delta(double S , double K , double T , double r , double v , bool is_put){
double d1 = (std::log(S/K) + (r+0.5*v*v)*T) / (v* std::sqrt(T));
if(is_put){
    return norm_cdf(d1) - 1.0;
}
return norm_cdf(d1);
}

class PriceResult{
public:

    double price ;
    double std_err ;
    double delta ;      // Monte Carlo estimate of delta (pathwise method)

};

class ChunkResult{
    public:
    double sum ;
    double sum_sq ;
    double sum_delta ;  // sum over paths of d(payoff)/dS, before discounting
};

// One simulated path for the normal draw z. Returns the payoff at expiry and
// puts the path's pathwise delta (before discounting) into path_delta.
inline double one_path(double S , double K , double drift , double vol , double z , bool is_put , double& path_delta){
double growth = std::exp(drift + vol*z);   // ST / S
double ST = S*growth;

// Pathwise delta: ST = S*growth, so moving S by 1 moves ST by growth.
// A call's payoff then moves by growth if it finished above K (else 0);
// a put's moves by -growth if it finished below K (else 0).
if(is_put){
     path_delta = (ST < K) ? -growth : 0.0 ;
     return std::max(K-ST, 0.0) ;
}
path_delta = (ST > K) ? growth : 0.0 ;
return std::max(ST-K , 0.0) ;
}

// Simulates n_samples samples with its own random generator.
//   antithetic = false: one sample = one path, from a fresh draw z.
//   antithetic = true:  one sample = a PAIR of paths, one from z and its
//                       mirror image from -z, and the sample is the average
//                       of the two payoffs. When z gives a high share price,
//                       -z gives a low one, so the errors of the two paths
//                       largely cancel and the pair average varies less than
//                       a single path does. Same random numbers, two paths.
// The sums are over samples, so the standard error that finish() computes
// from them is honest in both modes (the two paths of a pair are not
// independent, so they must not be counted as two separate samples).
ChunkResult  simulate_chunk(double S , double K ,double T, double r , double v , long long n_samples , unsigned seed , bool is_put , bool antithetic){
std::mt19937 rng(seed);
std::normal_distribution<double> norm(0.0 , 1.0);
double sum = 0.0;
double sum_sq = 0.0;
double sum_delta = 0.0;
double payoff = 0.0 ;
double delta = 0.0 ;

const double drift = (r-0.5*v*v)*T;    // the same for every path, so worked out once
const double vol = v*std::sqrt(T);

for(long long  i = 0 ; i < n_samples ; i++){
double z = norm(rng);
payoff = one_path(S, K, drift, vol, z, is_put, delta);

if(antithetic){
    double mirror_delta = 0.0;
    double mirror_payoff = one_path(S, K, drift, vol, -z, is_put, mirror_delta);
    payoff = 0.5*(payoff + mirror_payoff);
    delta = 0.5*(delta + mirror_delta);
}

sum = sum + payoff ;
sum_sq = sum_sq + (payoff*payoff);
sum_delta = sum_delta + delta ;

}
ChunkResult result ;

result.sum = sum ;
result.sum_sq = sum_sq ;
result.sum_delta = sum_delta ;

return result ;

 


}

// Turns raw totals into a price, its standard error and delta.
// Used by both the single-threaded and the multithreaded pricer.
PriceResult finish(double total_sum, double total_sq_sum, double total_delta_sum, long long n, double r, double T){
    double discount = std::exp(-r*T);
    double mean = total_sum / (double)n;
    double variance = total_sq_sum / (double)n - mean*mean;
    double std_dev = std::sqrt(variance);
    double std_error = discount * std_dev / std::sqrt((double)n);

    PriceResult result;
    result.price = discount * mean;
    result.std_err = std_error;
    result.delta = discount * total_delta_sum / (double)n;
    return result;
}

// n is the number of samples: paths, or pairs of paths with antithetic.
PriceResult monte_carlo_call(double S , double K , double T , double r, double v , long long  n , unsigned seed, bool is_put, bool antithetic){

    ChunkResult chunk = simulate_chunk(S,K,T,r,v,n,seed,is_put,antithetic) ;
    return finish(chunk.sum, chunk.sum_sq, chunk.sum_delta, n, r, T);


}

PriceResult monte_carlo_call_mt(double S , double K , double T , double r , double v , long long n , int n_threads , unsigned base_seed , bool is_put , bool antithetic){

    std::vector<std::thread> threads ;
    std::vector<ChunkResult> sums(n_threads) ; 

    long long base = n / n_threads ; 
    long long  rem = n % n_threads ; 

    double total_sum = 0.0 ; 
    double total_sq_sum = 0.0 ;
    double total_delta_sum = 0.0 ;


    try{
    for(int t = 0 ; t < n_threads ; t++){
       long long my_paths = base ;
        // this thread's path count plus leftover if t is the last thread.

        if(t == n_threads-1){
            my_paths = my_paths + rem ;
        }

        unsigned seed = base_seed + t ;

  threads.emplace_back([&, t, my_paths, seed]() {
                         //lambda

        sums[t] = simulate_chunk(S, K, T, r, v, my_paths, seed , is_put , antithetic);


         }

          );
    }
    }catch(...){
        // A thread failed to start (std::system_error, e.g. the OS ran out of
        // threads). The threads that did start must still be joined: destroying
        // a joinable std::thread calls std::terminate and crashes the program.
        // After joining, pass the error up so main prints it and exits cleanly.
        for(auto& th : threads){
            if(th.joinable()) th.join();
        }
        throw;
    }

    for(auto& th : threads){
        th.join();
    }
    for(int t = 0 ; t < n_threads ; t++){
        total_sum = total_sum + sums[t].sum;
        total_sq_sum = total_sq_sum + sums[t].sum_sq;
        total_delta_sum = total_delta_sum + sums[t].sum_delta;

    }
        return finish(total_sum, total_sq_sum, total_delta_sum, n, r, T);

}
// Turns text into a whole number. Only plain digits are accepted, so "-1",
// "abc", "8abc" and "" are rejected. Fails if the number is above max.
bool parse_whole(const std::string& arg, unsigned long long max, unsigned long long& out){
if(arg.empty()) return false;
for(char c : arg){
    if(c < '0' || c > '9') return false;
}
try{
    out = std::stoull(arg);
}catch(const std::exception&){
    return false;      // too big even for unsigned long long
}
return out <= max;
}

bool parse_decimal(const std::string& arg ,  double& out){
     if(arg.empty()){
        return false;
     }

 size_t used = 0 ;

 try{
    out = std::stod(arg , &used);
 }catch(const std::exception&){
    return false ;
 }

 if(arg.length() != used){
    return false ;
 }

 if(!std::isfinite(out)){
    return false ;
 }


 return true;
}

void print_usage(const char* prog){
std::cerr << "usage: " << prog << " <threads> [--bench] [--seed N] [--paths N]\n"
          << "       [--S X] [--K X] [--T X] [--r X] [--v X] [--put] [--antithetic]\n"
          << "       [--json] [--exact]\n"
          << "  <threads>   number of threads, whole number >= 1\n"
          << "  --bench     run only the multithreaded pricer and print one line:\n"
          << "              threads=N price=P std_err=E time_ms=T\n"
          << "  --seed N    base seed, whole number >= 0 (default 42); thread t uses N + t\n"
          << "  --paths N   number of paths, whole number >= 1 (default 10000000)\n"
          << "  --S X       share price now, above 0 (default 1400)\n"
          << "  --K X       strike price, above 0 (default 1500)\n"
          << "  --T X       time to expiry in years, above 0 (default 0.25)\n"
          << "  --r X       risk-free interest rate, e.g. 0.06 for 6%; may be 0 or negative (default 0.06)\n"
          << "  --v X       volatility, e.g. 0.30 for 30%, above 0 (default 0.30)\n"
          << "  --put       price a put instead of a call\n"
          << "  --antithetic  variance reduction: each random draw z also simulates the\n"
          << "              mirror path -z; needs --paths 2 or more (an odd count is\n"
          << "              rounded down to an even one)\n"
          << "  --json      run only the multithreaded pricer and print one JSON line:\n"
          << "              {\"price\":..,\"stderr\":..,\"ci95\":[lo,hi],\"delta\":..,\"reference\":..,\n"
          << "               \"referenceDelta\":..,\"elapsedMs\":..,\"paths\":..,\"threads\":..,\n"
          << "               \"antithetic\":true|false}\n"
          << "  --exact     no simulation: print the Black-Scholes price and delta as one\n"
          << "              JSON line in the same format (stderr 0, paths 0)" << std::endl;
}

int main(int argc, char* argv[])
{
unsigned long long value = 0;
if(argc < 2 || !parse_whole(argv[1], std::numeric_limits<int>::max(), value) || value < 1){
    print_usage(argv[0]);
    return 1;
}
int n_threads = (int)value;
bool bench = false;
bool json = false ;
bool exact = false ;
bool is_put = false ;
bool antithetic = false ;
unsigned seed = 42;
long long n = 10000000;

double S = 1400, K = 1500 , T = 0.25 , r = 0.06 , v = 0.30 ;


for(int i = 2 ; i < argc ; i++){
    std::string opt = argv[i];
    if(opt == "--bench"){
        bench = true;
    }else if(opt == "--json"){
        json = true;

    }else if(opt == "--exact"){
        exact = true;
    }else if(opt == "--put"){
        is_put = true;
    }else if(opt == "--antithetic"){
        antithetic = true;
    }else if(opt == "--seed" && i + 1 < argc
             && parse_whole(argv[i+1], std::numeric_limits<unsigned>::max(), value)){
        seed = (unsigned)value;
        i++;
    }else if(opt == "--paths" && i + 1 < argc
             && parse_whole(argv[i+1], std::numeric_limits<long long>::max(), value) && value >= 1){
        n = (long long)value;
        i++;
        
    }
    else if(opt == "--S" && i+1 < argc && parse_decimal(argv[i+1] , S) && S > 0 ){
        i++;
    }
    else if(opt == "--K" && i+1 < argc && parse_decimal(argv[i+1] , K) && K > 0){
        i++;
    }
    else if(opt == "--T" && i+1 < argc && parse_decimal(argv[i+1] , T) && T > 0){
        i++;
    }else if(opt == "--v" && i+1 < argc && parse_decimal(argv[i+1], v) && v > 0){
        i++;
    }else if(opt == "--r" && i+1 < argc && parse_decimal(argv[i+1] , r)){
        i++;
    }
    
    else{
        print_usage(argv[0]);      // unknown option, or a missing/invalid value
        return 1;
    }
}

// Samples to simulate. With antithetic variates one sample is a pair of
// paths, so n paths make n/2 samples (an odd path count is rounded down).
long long n_samples = antithetic ? n / 2 : n;
if(n_samples < 1){
    print_usage(argv[0]);          // --antithetic with --paths 1
    return 1;
}
long long paths_used = antithetic ? 2 * n_samples : n;


try{
   if(exact){
    // Black-Scholes only (the frontend's "bs" method): no paths, no sampling
    // error, so the interval is just the price itself.
    auto start = std::chrono::steady_clock::now();
    double exact_price = black_scholes(S,K,T,r,v,is_put);
    double exact_delta = black_scholes_delta(S,K,T,r,v,is_put);
    auto end = std::chrono::steady_clock::now();
    std::chrono::duration<double, std::milli> elapsed = end - start ;

    std::cout << std::fixed << std::setprecision(6)
              << "{\"price\":"           << exact_price
              << ",\"stderr\":0"
              << ",\"ci95\":["           << exact_price << "," << exact_price << "]"
              << ",\"delta\":"           << exact_delta
              << ",\"reference\":"       << exact_price
              << ",\"referenceDelta\":"  << exact_delta
              << ",\"elapsedMs\":"       << std::setprecision(3) << elapsed.count()
              << ",\"paths\":0"
              << ",\"threads\":1"
              << ",\"antithetic\":false"
              << "}" << std::endl;
    return 0;
   }
   if(json){
    auto start = std::chrono::steady_clock::now();
    PriceResult mt = monte_carlo_call_mt(S,K,T,r,v,n_samples,n_threads,seed,is_put,antithetic);
    auto end = std::chrono::steady_clock::now();
        std::chrono::duration<double, std::milli> elapsed = end - start ;
    
    double exact_price = black_scholes(S,K,T,r,v,is_put);

    double low = mt.price - 1.96 * mt.std_err;
    double high = mt.price + 1.96 * mt.std_err;

    // One line of JSON for the backend. Field names match the result
    // object in frontend/js/api.js; \" puts a real quote inside the string.
    std::cout << std::fixed << std::setprecision(6)
              << "{\"price\":"      << mt.price
              << ",\"stderr\":"     << mt.std_err
              << ",\"ci95\":["      << low << "," << high << "]"
              << ",\"delta\":"      << mt.delta
              << ",\"reference\":"  << exact_price
              << ",\"referenceDelta\":" << black_scholes_delta(S,K,T,r,v,is_put)
              << ",\"elapsedMs\":"  << std::setprecision(3) << elapsed.count()
              << ",\"paths\":"      << paths_used
              << ",\"threads\":"    << n_threads
              << ",\"antithetic\":" << (antithetic ? "true" : "false")
              << "}" << std::endl;
    return 0;
   }
    if(bench){
        auto start = std::chrono::steady_clock::now();
        PriceResult mt = monte_carlo_call_mt(S,K,T,r,v,n_samples,n_threads,seed,is_put,antithetic);
        auto end = std::chrono::steady_clock::now();
        std::chrono::duration<double, std::milli> elapsed = end - start ;

        std::cout << std::fixed
                  << "threads=" << n_threads
                  << " price=" << std::setprecision(4) << mt.price
                  << " std_err=" << mt.std_err
                  << " time_ms=" << std::setprecision(3) << elapsed.count() << std::endl;
        return 0;
    }

    double bs_price = black_scholes(S,K,T,r,v,is_put);

    auto start_st = std::chrono::steady_clock::now();
    PriceResult st_price = monte_carlo_call(S,K,T,r,v,n_samples,seed,is_put,antithetic);
    auto end_st = std::chrono::steady_clock::now();

    auto start_mt = std::chrono::steady_clock::now();
    PriceResult mt_price = monte_carlo_call_mt(S,K,T,r,v,n_samples,n_threads,seed,is_put,antithetic);
    auto end_mt = std::chrono::steady_clock::now();

    std::chrono::duration<double, std::milli> elapsed_st = end_st - start_st ;
    std::chrono::duration<double, std::milli> elapsed_mt = end_mt - start_mt ;

    // 95% interval: price +/- 1.96 standard errors
    double low  = mt_price.price - 1.96 * mt_price.std_err;
    double high = mt_price.price + 1.96 * mt_price.std_err;

    std::cout << std::fixed
              << "Paths: " << paths_used << "   Base seed: " << seed
              << (antithetic ? "   Antithetic variates: on (" : "")
              << (antithetic ? std::to_string(n_samples) + " pairs)" : "") << "\n"
              << "Black-Scholes price (exact):      " << std::setprecision(4) << bs_price << "\n"
              << "Monte Carlo, single-threaded:     " << st_price.price << " +/- " << st_price.std_err
              << "   time " << std::setprecision(3) << elapsed_st.count() << " ms\n"
              << "Monte Carlo, multithreaded:       " << std::setprecision(4) << mt_price.price << " +/- " << mt_price.std_err
              << "   time " << std::setprecision(3) << elapsed_mt.count() << " ms"
              << "   (" << n_threads << " threads)\n"
              << "95% interval (multithreaded):     " << std::setprecision(4) << low << " to " << high << "\n"
              << "Delta (multithreaded):            " << mt_price.delta
              << "   Black-Scholes delta: " << black_scholes_delta(S,K,T,r,v,is_put) << "\n"
              << "Speedup (this single run, not the official benchmark): "
              << std::setprecision(2) << elapsed_st.count() / elapsed_mt.count() << "x" << std::endl;
}catch(const std::exception& e){
    std::cerr << "error: " << e.what() << std::endl;   // e.g. the system could not start that many threads
    return 1;
}
return 0;
}
